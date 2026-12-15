"use client";

import { useState } from "react";
import { modes, type ModeFilter } from "@/lib/student-lesson-mode";

export default function StudentSourceFilter({ source, xdfId, children, selected, counts, labels, title, hint, mixedHint }: {
  source: string;
  xdfId?: string;
  children: React.ReactNode;
  selected: ModeFilter;
  counts: Record<ModeFilter, number>;
  labels: Record<ModeFilter, string>;
  title: string;
  hint: string;
  mixedHint: string;
}) {
  const [current, setCurrent] = useState(source);
  const [choice, setChoice] = useState(selected);
  const choices: ModeFilter[] = ["", ...modes];
  return <>
    <select name="sourceChannelId" value={current} onChange={e => {
      setCurrent(e.target.value);
      setChoice("");
    }}>
      {children}
    </select>
    {current === xdfId && (
      <div role="group" aria-label={title} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", flexBasis: "100%", order: 1 }}>
        <strong>{title}</strong>
        {choices.map(m => m === "mixed" && !counts.mixed && choice !== "mixed" ? null : (
          <label key={m} style={{ cursor: "pointer", padding: "6px 10px", borderRadius: 16,
            border: choice === m ? "1px solid #2563eb" : "1px solid #cbd5e1",
            background: choice === m ? "#eaf2ff" : "white", color: "#17365d" }}>
            <input type="radio" autoComplete="off" name="lessonMode" value={m} checked={choice === m}
              style={{ width: 14, height: 14, marginRight: 5, verticalAlign: "middle" }}
              onChange={e => { setChoice(m); e.currentTarget.form?.requestSubmit(); }} />
            {labels[m]}{source === xdfId ? " (" + counts[m] + ")" : ""}
          </label>
        ))}
        <small style={{ color: "#475569" }}>{hint}{counts.mixed > 0 ? " · " + mixedHint : ""}</small>
      </div>
    )}
  </>;
}
