package common

import (
	"strings"
	"testing"
)

func TestBuildEmailVerificationHTMLEscapesTextAndRendersCode(t *testing.T) {
	content := BuildEmailVerificationHTML(
		"25code <script>", "验证你的邮箱", "你好", "请完成邮箱验证", "邮箱验证码", "a1b2c3", "10 分钟内有效", "请勿转发验证码",
	)
	if !strings.Contains(content, "25code &lt;script&gt;") {
		t.Fatal("site name was not escaped in email HTML")
	}
	if strings.Contains(content, "<script>") {
		t.Fatal("untrusted text was rendered as markup")
	}
	if !strings.Contains(content, "a1b2c3") || !strings.Contains(content, "role=\"presentation\"") {
		t.Fatal("verification code or email-compatible layout is missing")
	}
}
