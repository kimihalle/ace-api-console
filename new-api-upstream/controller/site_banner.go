package controller

import (
	"errors"
	"net/url"
	"strings"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
)

var errInvalidSiteBanner = errors.New("Invalid site banner configuration")

// SiteBannerConfig is public-facing promotional copy configured by an admin.
// It deliberately contains plain text only; the console renders it as text.
type SiteBannerConfig struct {
	Enabled     bool   `json:"enabled"`
	Text        string `json:"text"`
	ActionLabel string `json:"actionLabel"`
	URL         string `json:"url"`
	Theme       string `json:"theme"`
}

func parseSiteBanner(raw string) (SiteBannerConfig, error) {
	config := SiteBannerConfig{Theme: "amber"}
	if strings.TrimSpace(raw) == "" {
		return config, nil
	}
	if err := common.Unmarshal([]byte(raw), &config); err != nil {
		return SiteBannerConfig{}, errInvalidSiteBanner
	}
	config.Text = strings.TrimSpace(config.Text)
	config.ActionLabel = strings.TrimSpace(config.ActionLabel)
	config.URL = strings.TrimSpace(config.URL)
	if config.Theme == "" {
		config.Theme = "amber"
	}
	if utf8.RuneCountInString(config.Text) > 140 || utf8.RuneCountInString(config.ActionLabel) > 32 || len(config.URL) > 2048 {
		return SiteBannerConfig{}, errInvalidSiteBanner
	}
	if config.Theme != "amber" && config.Theme != "coral" && config.Theme != "ink" {
		return SiteBannerConfig{}, errInvalidSiteBanner
	}
	if config.Enabled && config.Text == "" {
		return SiteBannerConfig{}, errInvalidSiteBanner
	}
	if (config.ActionLabel == "") != (config.URL == "") || !isSafeSiteBannerURL(config.URL) {
		return SiteBannerConfig{}, errInvalidSiteBanner
	}
	return config, nil
}

func isSafeSiteBannerURL(raw string) bool {
	if raw == "" {
		return true
	}
	if strings.ContainsAny(raw, "\\\r\n\t") {
		return false
	}
	if strings.HasPrefix(raw, "/") {
		if strings.HasPrefix(raw, "//") {
			return false
		}
		parsed, err := url.ParseRequestURI(raw)
		return err == nil && !parsed.IsAbs() && parsed.Host == ""
	}
	parsed, err := url.Parse(raw)
	return err == nil && (parsed.Scheme == "http" || parsed.Scheme == "https") && parsed.Host != "" && parsed.User == nil
}

func validateSiteBannerOption(raw string) (string, error) {
	config, err := parseSiteBanner(raw)
	if err != nil {
		return "", err
	}
	encoded, err := common.Marshal(config)
	if err != nil {
		return "", errInvalidSiteBanner
	}
	return string(encoded), nil
}
