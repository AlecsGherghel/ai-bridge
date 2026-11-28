export function repoWebUrl(remote) {
  const m = /^(?:ssh:\/\/|https:\/\/)?(?:[^@/]+@)?github\.com[:/]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec((remote ?? '').trim());
  return m ? `https://github.com/${m[1]}/${m[2]}` : null;
}

// GitHub redirects /issues/N to the pull request when N is one, so one URL form serves both.
function linkOutsideCode(text, repoUrl) {
  return text.replace(/(?<![\w/&[#])#(\d+)\b(?!\]\()/g, (ref, n) => `[${ref}](${repoUrl}/issues/${n})`);
}

export function linkRefs(markdown, repoUrl) {
  if (!repoUrl) return markdown;
  return markdown
    .split(/(```[\s\S]*?```|`[^`\n]*`|\[[^\]]*\]\([^)]*\))/)
    .map((part, i) => (i % 2 ? part : linkOutsideCode(part, repoUrl)))
    .join('');
}
