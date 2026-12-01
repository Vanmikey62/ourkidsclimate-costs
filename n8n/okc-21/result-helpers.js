// OKC-21 "Save failed page" (Code node): GitHub refused the save, so nothing was published.
const res = $input.first().json;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const why = res.error ? String(res.error.message || JSON.stringify(res.error)).slice(0, 400) : 'no commit came back';
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Not published</title></head>
<body style="font:15px/1.5 system-ui,sans-serif;max-width:700px;margin:32px auto;padding:0 16px;color:#17211C">
<h1>Not published</h1><p style="background:#FBEFEF;border:1px solid #E8B4B4;border-radius:12px;padding:16px">GitHub did not accept the change (${esc(why)}). Nothing was published and the pull request is still open.</p>
<p>Go back and press the button again. If it fails twice, the site data may have changed in the meantime: open the review link from the email again.</p></body></html>`;
return [{ json: { html } }];
