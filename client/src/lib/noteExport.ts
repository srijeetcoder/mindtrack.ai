import type { StudyNote } from "./api";

export function noteSlug(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "mindtrack-note";
}

export function downloadText(filename: string, text: string, type = "text/plain;charset=utf-8"): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const list = (title: string, items: string[]) =>
  items.length ? `\n## ${title}\n${items.map((i) => `- ${i}`).join("\n")}\n` : "";

export function noteMarkdown(note: StudyNote): string {
  return `# ${note.title}\n\n_Saved ${new Date(note.createdAt).toLocaleString()} · MindTrack AI_\n\n## Summary\n${note.summary}\n` +
    (note.extractedQuestion ? `\n## Question found\n${note.extractedQuestion}\n` : "") +
    (note.hint ? `\n**Hint:** ${note.hint}\n` : "") +
    (note.solutionSteps.length ? `\n## Solution steps\n${note.solutionSteps.map((s, i) => `${i + 1}. ${s}`).join("\n")}\n` : "") +
    list("Key concepts", note.keyConcepts) + list("Common traps", note.commonTraps) +
    list("Practice questions", note.practiceQuestions) +
    (note.contentText ? `\n## Original notes\n${note.contentText}\n` : "");
}

const texEscape = (s: string) => s
  .replace(/\\/g, "\\textbackslash{}")
  .replace(/([#$%&_{}])/g, "\\$1")
  .replace(/~/g, "\\textasciitilde{}")
  .replace(/\^/g, "\\textasciicircum{}");
const texList = (title: string, items: string[]) =>
  items.length ? `\n\\section*{${title}}\n\\begin{itemize}\n${items.map((i) => `\\item ${texEscape(i)}`).join("\n")}\n\\end{itemize}\n` : "";

export function noteLatex(note: StudyNote): string {
  return `\\documentclass[11pt,a4paper]{article}
\\usepackage[margin=2.2cm]{geometry}
\\usepackage{hyperref}
\\usepackage{enumitem}
\\title{${texEscape(note.title)}}
\\author{MindTrack AI}
\\date{${texEscape(new Date(note.createdAt).toLocaleDateString())}}
\\begin{document}
\\maketitle

\\section*{Summary}
${texEscape(note.summary)}
${note.extractedQuestion ? `\n\\section*{Question found}\n${texEscape(note.extractedQuestion)}\n` : ""}${note.hint ? `\n\\textbf{Hint:} ${texEscape(note.hint)}\n` : ""}${note.solutionSteps.length ? `\n\\section*{Solution steps}\n\\begin{enumerate}\n${note.solutionSteps.map((s) => `\\item ${texEscape(s)}`).join("\n")}\n\\end{enumerate}\n` : ""}${texList("Key concepts", note.keyConcepts)}${texList("Common traps", note.commonTraps)}${texList("Practice questions", note.practiceQuestions)}${note.contentText ? `\n\\section*{Original notes}\n${texEscape(note.contentText)}\n` : ""}
\\end{document}
`;
}

const htmlEscape = (s: string) => s.replace(/[&<>"']/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[c]!));
const htmlList = (title: string, items: string[], ordered = false) => items.length
  ? `<h2>${title}</h2><${ordered ? "ol" : "ul"}>${items.map((i) => `<li>${htmlEscape(i)}</li>`).join("")}</${ordered ? "ol" : "ul"}>` : "";

export function notePrintHtml(note: StudyNote): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${htmlEscape(note.title)}</title>
<style>
@page{size:A4;margin:18mm}body{font-family:Georgia,'Times New Roman',serif;color:#222;max-width:760px;margin:40px auto;padding:0 24px;line-height:1.65}
h1{text-align:center;font-size:28px;margin-bottom:4px}.meta{text-align:center;color:#555;margin-bottom:28px}
h2{font-size:18px;margin:24px 0 8px;border-bottom:1px solid #ddd;padding-bottom:4px}li{margin:4px 0}
.original{white-space:pre-wrap;background:#faf8f1;border:1px solid #e5dfcf;border-radius:8px;padding:14px}
@media print{body{margin:0 auto}}
</style></head><body>
<h1>${htmlEscape(note.title)}</h1><p class="meta">MindTrack AI · ${htmlEscape(new Date(note.createdAt).toLocaleString())}</p>
<h2>Summary</h2><p>${htmlEscape(note.summary)}</p>
${note.extractedQuestion ? `<h2>Question found</h2><p>${htmlEscape(note.extractedQuestion)}</p>` : ""}
${note.hint ? `<p><strong>Hint:</strong> ${htmlEscape(note.hint)}</p>` : ""}
${htmlList("Solution steps", note.solutionSteps, true)}
${htmlList("Key concepts", note.keyConcepts)}
${htmlList("Common traps", note.commonTraps)}
${htmlList("Practice questions", note.practiceQuestions)}
${note.contentText ? `<h2>Original notes</h2><div class="original">${htmlEscape(note.contentText)}</div>` : ""}
<script>window.onload=()=>setTimeout(()=>window.print(),250)</script>
</body></html>`;
}

export function printNotePdf(note: StudyNote): boolean {
  const url = URL.createObjectURL(new Blob([notePrintHtml(note)], { type: "text/html;charset=utf-8" }));
  const win = window.open(url, "_blank");
  if (!win) { URL.revokeObjectURL(url); return false; }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}
