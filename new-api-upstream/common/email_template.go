package common

import (
	"html/template"
	"strings"
)

type verificationEmailData struct {
	SystemName   string
	Heading      string
	Greeting     string
	Instructions string
	CodeLabel    string
	Code         string
	Validity     string
	SecurityNote string
}

var verificationEmailTemplate = template.Must(template.New("email-verification").Parse(`<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light">
  <title>{{.Heading}}</title>
</head>
<body style="margin:0;padding:0;background:#f4f1ec;color:#29251f;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,'Noto Sans',sans-serif;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">{{.Instructions}}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;background:#f4f1ec;padding:36px 14px;">
    <tr><td align="center">
      <table role="presentation" width="560" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:560px;background:#fffdfa;border:1px solid #e9e1d8;border-radius:18px;overflow:hidden;">
        <tr><td style="height:5px;background:#b96549;font-size:0;line-height:0;">&nbsp;</td></tr>
        <tr><td style="padding:30px 34px 32px;">
          <table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>
            <td valign="middle" style="width:38px;height:38px;border-radius:11px;background:#29251f;color:#fffdfa;text-align:center;font-size:13px;font-weight:750;letter-spacing:-1px;">25</td>
            <td valign="middle" style="padding-left:11px;color:#29251f;font-size:15px;font-weight:700;letter-spacing:-.2px;">{{.SystemName}}<div style="padding-top:3px;color:#9b8c7f;font-size:9px;font-weight:600;letter-spacing:1.35px;">ACCOUNT SECURITY</div></td>
          </tr></table>
          <div style="padding-top:33px;color:#a65d43;font-size:11px;font-weight:700;letter-spacing:1.2px;">{{.CodeLabel}}</div>
          <h1 style="margin:8px 0 12px;color:#29251f;font-size:25px;line-height:1.35;font-weight:700;letter-spacing:-.6px;">{{.Heading}}</h1>
          <p style="margin:0;color:#6f655b;font-size:14px;line-height:1.8;">{{.Greeting}}</p>
          <p style="margin:8px 0 0;color:#6f655b;font-size:14px;line-height:1.8;">{{.Instructions}}</p>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;margin:24px 0 17px;border:1px solid #eadfd4;border-radius:12px;background:#faf6f1;">
            <tr><td align="center" style="padding:19px 14px 20px;">
              <div style="color:#8c7b6d;font-size:10px;font-weight:650;letter-spacing:1px;">{{.CodeLabel}}</div>
              <div style="padding-top:9px;color:#9d543d;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:30px;line-height:1.25;font-weight:750;letter-spacing:5px;">{{.Code}}</div>
            </td></tr>
          </table>
          <p style="margin:0;color:#796e63;font-size:12px;line-height:1.8;">{{.Validity}}</p>
          <p style="margin:15px 0 0;padding-top:15px;border-top:1px solid #eee7df;color:#9a8e82;font-size:11px;line-height:1.75;">{{.SecurityNote}}</p>
        </td></tr>
      </table>
      <p style="margin:16px 0 0;color:#a1968b;font-size:10px;line-height:1.6;">{{.SystemName}} · Automated message</p>
    </td></tr>
  </table>
</body>
</html>`))

// BuildEmailVerificationHTML returns a compact, table-based HTML email that
// remains readable in common email clients. html/template escapes all text
// fields so the configured site name and translated copy cannot inject markup.
func BuildEmailVerificationHTML(systemName, heading, greeting, instructions, codeLabel, code, validity, securityNote string) string {
	data := verificationEmailData{
		SystemName:   systemName,
		Heading:      heading,
		Greeting:     greeting,
		Instructions: instructions,
		CodeLabel:    codeLabel,
		Code:         code,
		Validity:     validity,
		SecurityNote: securityNote,
	}
	var body strings.Builder
	_ = verificationEmailTemplate.Execute(&body, data)
	return body.String()
}
