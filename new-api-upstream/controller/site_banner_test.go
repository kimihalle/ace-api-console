package controller

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestSiteBannerValidationAndNormalization(t *testing.T) {
	tests := []struct {
		name    string
		value   string
		wantErr bool
	}{
		{name: "empty legacy value stays disabled", value: ""},
		{name: "local action link", value: `{"enabled":true,"text":"  New model  ","actionLabel":"Details","url":"/console/models","theme":"amber"}`},
		{name: "HTTPS action link", value: `{"enabled":true,"text":"New model","actionLabel":"Details","url":"https://example.test/models","theme":"coral"}`},
		{name: "rejects script scheme", value: `{"enabled":true,"text":"New model","actionLabel":"Go","url":"javascript:alert(1)","theme":"amber"}`, wantErr: true},
		{name: "rejects protocol-relative URL", value: `{"enabled":true,"text":"New model","actionLabel":"Go","url":"//example.test","theme":"amber"}`, wantErr: true},
		{name: "requires visible copy when enabled", value: `{"enabled":true,"text":" ","theme":"amber"}`, wantErr: true},
		{name: "rejects invalid theme", value: `{"enabled":false,"text":"New model","theme":"neon"}`, wantErr: true},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			result, err := validateSiteBannerOption(test.value)
			if test.wantErr {
				assert.Error(t, err)
				return
			}
			require.NoError(t, err)
			config, err := parseSiteBanner(result)
			require.NoError(t, err)
			if test.value == "" {
				assert.False(t, config.Enabled)
				assert.Equal(t, "amber", config.Theme)
			} else {
				assert.True(t, config.Enabled)
				assert.Equal(t, "New model", config.Text)
			}
		})
	}
}
