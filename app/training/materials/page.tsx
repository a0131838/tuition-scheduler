import {
  canApproveMaterials,
  topicOf,
  reservedTopics,
  setApprovalPolicy,
} from "@/lib/sop-approval";
import { getCurrentUser, isOwnerManager } from "@/lib/auth";
import {
  BUSINESS_UPLOAD_PREFIX,
  deleteStoredBusinessFile,
} from "@/lib/business-file-storage";
import { formatBusinessDateTime } from "@/lib/date-only";
import { getLang, t } from "@/lib/i18n";
import {
  createTrainingMaterial,
  updateTrainingMaterial,
  transitionTrainingMaterial,
} from "@/lib/training-material-write";
import { storeSharedDocFile } from "@/lib/shared-doc-files";
import {
  deleteSharedDocFromS3,
  parseSharedDocS3Path,
} from "@/lib/shared-doc-storage";
import {
  getTeacherTrainingMaterials,
  isTeacherTrainingMaterialOperator,
  TEACHER_TRAINING_CATEGORY,
  OPERATIONS_SOP_CATEGORY,
  isOperationsSopAuthor,
  type TeacherTrainingMaterialState,
  type TeacherTrainingMaterialDecision,
} from "@/lib/teacher-training-materials";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import Link from "next/link";
import { redirect } from "next/navigation";

const panel = {
  border: "1px solid #dbe5ef",
  borderRadius: 8,
  padding: 16,
  background: "#fff",
};

function text(value: FormDataEntryValue | null | undefined) {
  return String(value ?? "").trim();
}

function materialError(category: string, error: unknown): never {
  redirect(
    `/training/materials?category=${encodeURIComponent(category)}&err=${encodeURIComponent(error instanceof Error ? error.message : "Material update failed / 材料更新失败")}`,
  );
}

async function requireMaterialOperator(category = TEACHER_TRAINING_CATEGORY) {
  const user = await getCurrentUser();
  if (
    !user ||
    user.isObserver ||
    !(category === OPERATIONS_SOP_CATEGORY
      ? await isOperationsSopAuthor(user)
      : await isTeacherTrainingMaterialOperator(user))
  )
    materialError(
      category,
      new Error(
        "Teacher training material access required / 需要培训材料管理权限",
      ),
    );
  return user;
}

async function uploadMaterialAction(formData: FormData) {
  "use server";
  const category =
    text(formData.get("category")) === OPERATIONS_SOP_CATEGORY
      ? OPERATIONS_SOP_CATEGORY
      : TEACHER_TRAINING_CATEGORY;
  const user = await requireMaterialOperator(category);
  const title = text(formData.get("title")).slice(0, 120);
  const version = text(formData.get("version")).slice(0, 30);
  const summary = text(formData.get("summary")).slice(0, 500);
  const file = formData.get("file");
  if (!title || !version || !(file instanceof File) || !file.size)
    materialError(
      category,
      new Error(
        "Title, version and file are required / 请填写标题、版本及文件",
      ),
    );

  const stored = await storeSharedDocFile(file, {
    categoryName: category,
  }).catch((error) => materialError(category, error));
  try {
    await createTrainingMaterial({
      actorId: user.id,
      category,
      topic: text(formData.get("topic")),
      title,
      version,
      summary,
      file: stored,
    });
  } catch (error) {
    await deleteMaterialFile(stored.relativePath).catch(() => false);
    materialError(category, error);
  }

  refreshSop();
  redirect(
    `/training/materials?category=${encodeURIComponent(category)}&msg=draft-created`,
  );
}

async function deleteMaterialFile(filePath: string) {
  if (parseSharedDocS3Path(filePath)) return deleteSharedDocFromS3(filePath);
  return deleteStoredBusinessFile(filePath, BUSINESS_UPLOAD_PREFIX.sharedDocs);
}

async function updateMaterialDraftAction(formData: FormData) {
  "use server";
  const category =
    text(formData.get("category")) === OPERATIONS_SOP_CATEGORY
      ? OPERATIONS_SOP_CATEGORY
      : TEACHER_TRAINING_CATEGORY;
  const user = await requireMaterialOperator(category);
  const id = text(formData.get("id"));
  const title = text(formData.get("title")).slice(0, 120);
  const version = text(formData.get("version")).slice(0, 30);
  const summary = text(formData.get("summary")).slice(0, 500);
  const file = formData.get("file");
  if (!id || !title || !version || !(file instanceof File) || !file.size) {
    materialError(
      category,
      new Error(
        "Title, version and replacement file are required / 请填写标题、版本及替换文件",
      ),
    );
  }

  const stored = await storeSharedDocFile(file, {
    categoryName: category,
  }).catch((error) => materialError(category, error));
  try {
    await updateTrainingMaterial({
      actorId: user.id,
      id,
      expectedUpdatedAt: text(formData.get("expectedUpdatedAt")),
      title,
      version,
      summary,
      file: stored,
    });
  } catch (error) {
    await deleteMaterialFile(stored.relativePath).catch(() => false);
    materialError(category, error);
  }
  // Keep previous bytes referenced by audit history; unlinked raw URLs are not public.

  refreshSop();
  redirect(
    `/training/materials?category=${encodeURIComponent(category)}&msg=draft-updated`,
  );
}

async function transitionMaterialAction(formData: FormData) {
  "use server";
  const category =
    text(formData.get("category")) === OPERATIONS_SOP_CATEGORY
      ? OPERATIONS_SOP_CATEGORY
      : TEACHER_TRAINING_CATEGORY;
  const user = await requireMaterialOperator(category);
  const id = text(formData.get("id"));
  const decision = text(
    formData.get("decision"),
  ) as TeacherTrainingMaterialDecision;
  const note = text(formData.get("note")).slice(0, 500);
  try {
    await transitionTrainingMaterial({
      actorId: user.id,
      id,
      expectedUpdatedAt: text(formData.get("expectedUpdatedAt")),
      decision,
      note,
    });
  } catch (error) {
    materialError(category, error);
  }
  refreshSop();
  redirect(
    `/training/materials?category=${encodeURIComponent(category)}&msg=${decision.toLowerCase()}`,
  );
}

function refreshSop() {
  for (const path of [
    "/training/materials",
    "/training",
    "/training/sop-review",
    "/admin/approvals",
  ])
    revalidatePath(path);
}
async function changeTopic(form: FormData) {
  "use server";
  const category = text(form.get("category"));
  const user = await getCurrentUser();
  if (!user) redirect("/admin/login");
  try {
    await setApprovalPolicy(user.id, {
      kind: "topic",
      id: text(form.get("id")),
      mode: text(form.get("mode")),
    });
  } catch (e) {
    materialError(category, e);
  }
  refreshSop();
  redirect(
    "/training/materials?category=" +
      encodeURIComponent(category) +
      "&msg=policy",
  );
}

const stateLabel: Record<
  TeacherTrainingMaterialState,
  { en: string; zh: string; color: string }
> = {
  DRAFT: { en: "Draft", zh: "草稿", color: "#475569" },
  SUBMITTED: { en: "Pending approval", zh: "待审批", color: "#a16207" },
  PUBLISHED: { en: "Published", zh: "已发布", color: "#047857" },
  NEEDS_REVISION: { en: "Needs revision", zh: "需修改", color: "#b45309" },
  ARCHIVED: { en: "Archived", zh: "已归档", color: "#64748b" },
};

export default async function TeacherTrainingMaterialsPage({
  searchParams,
}: {
  searchParams?: Promise<{
    msg?: string;
    err?: string;
    category?: string;
    history?: string;
    pending?: string;
  }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/admin/login");
  const sp = await searchParams;
  const category =
    sp?.category === OPERATIONS_SOP_CATEGORY
      ? OPERATIONS_SOP_CATEGORY
      : TEACHER_TRAINING_CATEGORY;
  const operations = category === OPERATIONS_SOP_CATEGORY;
  const operator = operations
    ? await isOperationsSopAuthor(user)
    : await isTeacherTrainingMaterialOperator(user);
  const canWrite = !user.isObserver && operator;
  if (
    user.role === "STUDENT" ||
    (!operations && user.role !== "TEACHER" && !operator)
  )
    redirect("/training");
  const owner = !user.isObserver && isOwnerManager(user);
  const allMaterials = await getTeacherTrainingMaterials(user, category);
  const reviews = await prisma.sopReview.findMany({
    where: { key: { in: allMaterials.map((m) => "MATERIAL:" + m.id) } },
  });
  const reviewMap = new Map(reviews.map((r) => [r.key, r]));
  const approver = await canApproveMaterials(user);
  const topic = (id: string) =>
    topicOf(id, reviewMap.get("MATERIAL:" + id)?.topicKey);
  const reserved = operator
    ? await reservedTopics(allMaterials.map((m) => topic(m.id)))
    : new Set<string>();
  const permitted = (id: string) =>
    approver && (owner || !reserved.has(topic(id)));
  const listUrl =
    "/training/materials?category=" + encodeURIComponent(category);
  const pending = allMaterials.filter(
    (m) =>
      m.materialState === "SUBMITTED" &&
      reviewMap.get("MATERIAL:" + m.id)?.status !== "WITHDRAWN" &&
      permitted(m.id),
  );
  const focused = approver && sp?.pending === "1";
  const materials = focused
    ? pending
    : allMaterials.filter(
        (m) =>
          (sp?.history === "1" && operator) ||
          (m.materialState !== "ARCHIVED" &&
            reviewMap.get("MATERIAL:" + m.id)?.status !== "WITHDRAWN"),
      );
  const lang = await getLang();

  return (
    <main
      style={{
        maxWidth: 1180,
        margin: "0 auto",
        padding: 24,
        background: "#f6f8fb",
        minHeight: "100vh",
        color: "#172033",
      }}
    >
      <section
        style={{
          ...panel,
          background: "linear-gradient(135deg,#ecfdf5,#eff6ff)",
          marginBottom: 16,
        }}
      >
        <div style={{ color: "#0f766e", fontWeight: 800, fontSize: 12 }}>
          {operations
            ? "Operational SOP / 运营操作SOP"
            : t(lang, "Teacher training materials", "老师培训材料")}
        </div>
        <h1>
          {operations
            ? "Operational SOP / 运营操作SOP"
            : t(lang, "Teacher Training Material Library", "老师培训材料库")}
        </h1>
        <p>
          {operations
            ? "Published for all staff / 发布后全体员工可见"
            : "Published for teachers / 发布后老师可见"}
        </p>
        {operator && (
          <p>
            Save draft → Submit for approval → Publish or return for revision.
            Document ownership alone does not grant approval. / 保存草稿 →
            提交审批 → 发布或退回。文件负责人需有审批权限才能发布。
          </p>
        )}
        {approver && (
          <p>
            <Link href={listUrl + "&pending=1"}>
              Awaiting my approval / 待我审批 ({pending.length})
            </Link>{" "}
            · <Link href={listUrl}>All current materials / 全部当前材料</Link>
          </p>
        )}
        <a
          href="/api/training/guides/SOP_WORKSPACE"
          target="_blank"
          rel="noreferrer"
        >
          How to submit and approve / 提交与审批指南
        </a>
        <p>
          {(user.role === "TEACHER" ||
            !operations ||
            (await isTeacherTrainingMaterialOperator(user))) && (
            <Link href="/training/materials">Teacher materials / 老师材料</Link>
          )}{" "}
          ·{" "}
          <Link
            href={`/training/materials?category=${encodeURIComponent(OPERATIONS_SOP_CATEGORY)}`}
          >
            Operational SOP / 运营SOP
          </Link>{" "}
          ·{" "}
          <Link href="/training/sop-review">
            SOP inventory & review / SOP目录与复核
          </Link>
        </p>
        <Link href="/training">
          {t(lang, "Back to Training Centre", "返回培训中心")}
        </Link>
      </section>

      {sp?.err ? (
        <section
          role="alert"
          style={{ ...panel, color: "#b42318", marginBottom: 16 }}
        >
          {sp.err}
        </section>
      ) : null}
      {sp?.msg ? (
        <section
          style={{
            ...panel,
            borderColor: "#86efac",
            background: "#f0fdf4",
            marginBottom: 16,
          }}
        >
          {t(lang, "Training material status updated.", "培训材料状态已更新。")}
        </section>
      ) : null}

      {canWrite && !focused ? (
        <section style={{ ...panel, marginBottom: 16 }}>
          <h2>{t(lang, "Create a material draft", "创建培训材料草稿")}</h2>
          <form
            action={uploadMaterialAction}
            style={{ display: "grid", gap: 10 }}
          >
            <input type="hidden" name="category" value={category} />
            <label>
              {t(lang, "Title", "标题")}
              <input
                name="title"
                maxLength={120}
                required
                style={{ display: "block", width: "100%" }}
              />
            </label>
            <label>
              Topic identifier / 同一流程编号（新版沿用；留空按标题匹配）
              <input
                name="topic"
                maxLength={120}
                style={{ display: "block", width: "100%" }}
              />
            </label>
            <label>
              {t(lang, "Version", "版本")}
              <input
                name="version"
                maxLength={30}
                placeholder="2026-08 v1"
                required
                style={{ display: "block", width: "100%" }}
              />
            </label>
            <label>
              {t(lang, "Summary", "内容说明")}
              <textarea
                name="summary"
                maxLength={500}
                rows={3}
                style={{ display: "block", width: "100%" }}
              />
            </label>
            <label>
              {t(lang, "File", "文件")}
              <input
                name="file"
                type="file"
                accept=".pdf,.doc,.docx,.ppt,.pptx"
                required
                style={{ display: "block" }}
              />
            </label>
            <button type="submit">{t(lang, "Save draft", "保存草稿")}</button>
          </form>
        </section>
      ) : null}

      {operator ? (
        <p>
          <Link
            href={`/training/materials?category=${encodeURIComponent(category)}&history=1`}
          >
            View archived versions / 查看历史归档
          </Link>
        </p>
      ) : null}
      <section style={{ display: "grid", gap: 12 }}>
        {materials.length === 0 ? (
          <div style={panel}>
            {t(lang, "No materials available.", "目前没有可用材料。")}
          </div>
        ) : null}
        {materials.map((material) => {
          const label = stateLabel[material.materialState];
          const review = reviewMap.get("MATERIAL:" + material.id);
          const withdrawn = review?.status === "WITHDRAWN";
          const latestNote = operator
            ? material.audits.find(
                (a) =>
                  a.action === "TRAINING_NEEDS_REVISION" &&
                  material.materialState === "NEEDS_REVISION",
              )?.note
            : null;
          const publication = material.audits.find(
            (a) => a.action === "TRAINING_PUBLISHED",
          );
          const replacing =
            material.materialState === "SUBMITTED" &&
            allMaterials.find(
              (m) =>
                m.materialState === "PUBLISHED" &&
                topic(m.id) === topic(material.id) &&
                reviewMap.get("MATERIAL:" + m.id)?.status !== "WITHDRAWN",
            );
          return (
            <article id={material.id} key={material.id} style={panel}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  gap: 12,
                  flexWrap: "wrap",
                }}
              >
                <div>
                  <h3 style={{ margin: 0 }}>{material.title}</h3>
                  <small>
                    {material.originalFileName} ·{" "}
                    {formatBusinessDateTime(material.createdAt)} ·{" "}
                    {material.uploader.name}
                  </small>
                </div>
                <strong style={{ color: label.color }}>
                  {t(lang, label.en, label.zh)}
                </strong>
              </div>
              <p>
                Document owner / 文件负责人 ·{" "}
                {review?.ownerName || material.uploader.name}　|　Approver /
                审批人 ·{" "}
                {publication?.actor.name ||
                  (reserved.has(topic(material.id))
                    ? "System owner only / 仅系统负责人"
                    : "System owner or authorised approver / 系统负责人或授权审批人")}
              </p>
              {operator && (
                <p>
                  Topic / 流程编号 ·{" "}
                  {review?.topicKey?.split(":").slice(1).join(":") || "—"}
                  {reserved.has(topic(material.id)) &&
                    " · Reserved for system owner / 仅系统负责人终审"}
                </p>
              )}
              {owner && review && !withdrawn && (
                <details>
                  <summary>
                    Final approval for this topic / 本流程终审设置
                  </summary>
                  <form action={changeTopic}>
                    <input type="hidden" name="category" value={category} />
                    <input type="hidden" name="id" value={material.id} />
                    <p>
                      Applies to every version with the same topic in this
                      library. / 适用于本库同编号的所有版本。
                    </p>
                    <input
                      type="hidden"
                      name="mode"
                      value={
                        reserved.has(topic(material.id)) ? "TEAM" : "OWNER"
                      }
                    />
                    <button type="submit">
                      {reserved.has(topic(material.id))
                        ? "Allow delegated approval / 允许授权审批"
                        : "Reserve for system owner / 仅系统负责人终审"}
                    </button>
                  </form>
                </details>
              )}
              {material.materialState === "PUBLISHED" && !withdrawn && (
                <p>
                  Next review / 下次复核 ·{" "}
                  {review?.nextReviewAt
                    ? formatBusinessDateTime(review.nextReviewAt)
                    : "—"}
                  　
                  <Link
                    href={
                      "/training/sop-review?key=" +
                      encodeURIComponent("MATERIAL:" + material.id)
                    }
                  >
                    Review & feedback / 复核与反馈
                  </Link>
                </p>
              )}
              <p style={{ whiteSpace: "pre-wrap" }}>{material.remarks}</p>
              {latestNote && (
                <p style={{ color: "#92400e" }}>
                  Revision required / 退回意见 · {latestNote}
                </p>
              )}
              {withdrawn ? (
                <p>Withdrawn / 已下架</p>
              ) : (
                <>
                  <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                    <a
                      href={`/api/training/materials/${material.id}/file`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {t(lang, "Open", "打开")}
                    </a>
                    <a
                      href={`/api/training/materials/${material.id}/file?download=1`}
                    >
                      {t(lang, "Download", "下载")}
                    </a>
                  </div>
                  {canWrite &&
                  ["DRAFT", "NEEDS_REVISION"].includes(
                    material.materialState,
                  ) ? (
                    <div style={{ marginTop: 12, display: "grid", gap: 10 }}>
                      <details>
                        <summary style={{ cursor: "pointer", fontWeight: 700 }}>
                          {t(lang, "Replace or revise draft", "替换或修改草稿")}
                        </summary>
                        <form
                          action={updateMaterialDraftAction}
                          style={{ display: "grid", gap: 8, marginTop: 10 }}
                        >
                          <input
                            type="hidden"
                            name="category"
                            value={category}
                          />
                          <input type="hidden" name="id" value={material.id} />
                          <input
                            type="hidden"
                            name="expectedUpdatedAt"
                            value={material.updatedAt.toISOString()}
                          />
                          <label>
                            {t(lang, "Title", "标题")}
                            <input
                              name="title"
                              defaultValue={material.title}
                              maxLength={120}
                              required
                              style={{ display: "block", width: "100%" }}
                            />
                          </label>
                          <label>
                            {t(lang, "New version", "新版本")}
                            <input
                              name="version"
                              maxLength={30}
                              placeholder="2026-08 v2"
                              required
                              style={{ display: "block", width: "100%" }}
                            />
                          </label>
                          <label>
                            {t(lang, "Revision summary", "修改说明")}
                            <textarea
                              name="summary"
                              maxLength={500}
                              rows={2}
                              style={{ display: "block", width: "100%" }}
                            />
                          </label>
                          <label>
                            {t(lang, "Replacement file", "替换文件")}
                            <input
                              name="file"
                              type="file"
                              accept=".pdf,.doc,.docx,.ppt,.pptx"
                              required
                              style={{ display: "block" }}
                            />
                          </label>
                          <button type="submit">
                            {t(lang, "Update draft", "更新草稿")}
                          </button>
                        </form>
                      </details>
                      <form action={transitionMaterialAction}>
                        <input type="hidden" name="category" value={category} />
                        <input type="hidden" name="id" value={material.id} />
                        <input
                          type="hidden"
                          name="expectedUpdatedAt"
                          value={material.updatedAt.toISOString()}
                        />
                        <input type="hidden" name="decision" value="SUBMIT" />
                        <button type="submit">
                          {t(lang, "Submit for approval", "提交审批")}
                        </button>
                      </form>
                    </div>
                  ) : null}
                  {permitted(material.id) &&
                  material.materialState === "SUBMITTED" ? (
                    <form
                      action={transitionMaterialAction}
                      style={{ display: "grid", gap: 8, marginTop: 10 }}
                    >
                      <input type="hidden" name="category" value={category} />
                      <input type="hidden" name="id" value={material.id} />
                      <input
                        type="hidden"
                        name="expectedUpdatedAt"
                        value={material.updatedAt.toISOString()}
                      />
                      <textarea
                        name="note"
                        rows={2}
                        placeholder={t(
                          lang,
                          "Internal note. For revision, enter at least 10 characters.",
                          "内部备注，退回时请填写至少10个字符的修改意见",
                        )}
                      />
                      {replacing && (
                        <strong>
                          Publishing archives / 发布后将归档 · {replacing.title}{" "}
                          · {replacing.remarks?.split("\n")[0]}
                        </strong>
                      )}
                      <label>
                        {t(lang, "Decision", "处理方式")}
                        <select name="decision" defaultValue="" required>
                          <option value="" disabled>
                            Choose / 请选择
                          </option>
                          <option value="PUBLISH">
                            {t(lang, "Publish", "发布")}
                          </option>
                          <option value="REVISION">
                            {t(lang, "Return for revision", "退回修改")}
                          </option>
                        </select>
                      </label>
                      <button type="submit">
                        {t(lang, "Apply decision", "确认处理")}
                      </button>
                    </form>
                  ) : null}
                  {permitted(material.id) &&
                  material.materialState === "PUBLISHED" ? (
                    <form
                      action={transitionMaterialAction}
                      style={{ marginTop: 10 }}
                    >
                      <input type="hidden" name="category" value={category} />
                      <input type="hidden" name="id" value={material.id} />
                      <input
                        type="hidden"
                        name="expectedUpdatedAt"
                        value={material.updatedAt.toISOString()}
                      />
                      <input type="hidden" name="decision" value="ARCHIVE" />
                      <label>
                        <input type="checkbox" required /> Remove from staff
                        access / 确认停止员工访问{" "}
                      </label>
                      <button type="submit">
                        {t(lang, "Archive", "归档")}
                      </button>
                    </form>
                  ) : null}
                </>
              )}
            </article>
          );
        })}
      </section>
    </main>
  );
}
