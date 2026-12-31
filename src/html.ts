/** The page shell, shared by the extension and the UI tests so that both run under the same security policy. */
export function pageHtml(o: { csp: string; nonce: string; script: string; styles: string[] }): string {
  const policy = [
    "default-src 'none'",
    `style-src ${o.csp} 'unsafe-inline'`,
    `script-src 'nonce-${o.nonce}'`,
    `font-src ${o.csp}`,
    "img-src data: blob:",
    "worker-src blob:",
  ].join("; ");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="viewport" content="width=device-width, initial-scale=1">
${o.styles.map((s) => `<link rel="stylesheet" href="${s}">`).join("\n")}
<title>OpenWave</title>
</head>
<body>
<div id="root"></div>
<script nonce="${o.nonce}" src="${o.script}"></script>
</body>
</html>`;
}
