/** Markdown for one course's notes, in the order given (already lesson order). */
export function notesToMarkdown(courseTitle: string, notes: { lessonTitle: string; text: string }[]): string {
  const body = notes.map((n) => `## ${n.lessonTitle}\n\n${n.text}\n`).join("\n");
  return `# ${courseTitle} — my notes\n\n${body}`;
}

/** Triggers a browser download of `text` as a file; no server round-trip. */
export function downloadText(filename: string, text: string, type = "text/markdown") {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
