package controller

import (
	"bytes"
	"crypto/sha256"
	"fmt"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/gin-gonic/gin"
	_ "golang.org/x/image/webp"
)

// Relative to the server's working directory (/data on the persistent Docker volume).
const siteLogoDirectory = "site-assets/logos"
const siteLogoURLPrefix = "/api/site-logo/"
const siteLogoMaxBytes = 2 << 20
const siteLogoRequirements = "Use a PNG, JPEG or WebP logo up to 2 MB and 2048 × 2048 pixels."

var siteLogoFilename = regexp.MustCompile(`^[a-f0-9]{64}\.(png|jpeg|webp)$`)

func siteLogoExists(url string) bool {
	name, ok := strings.CutPrefix(url, siteLogoURLPrefix)
	if !ok || !siteLogoFilename.MatchString(name) {
		return false
	}
	info, err := os.Stat(filepath.Join(siteLogoDirectory, name))
	return err == nil && info.Mode().IsRegular()
}

func UploadSiteLogo(c *gin.Context) {
	data, err := io.ReadAll(io.LimitReader(c.Request.Body, siteLogoMaxBytes+1))
	if err != nil || len(data) > siteLogoMaxBytes {
		common.ApiErrorStatus(c, http.StatusBadRequest, common.NewMessage(siteLogoRequirements))
		return
	}
	cfg, format, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || (format != "png" && format != "jpeg" && format != "webp") ||
		cfg.Width < 1 || cfg.Height < 1 || cfg.Width > 2048 || cfg.Height > 2048 {
		common.ApiErrorStatus(c, http.StatusBadRequest, common.NewMessage(siteLogoRequirements))
		return
	}
	if _, _, err = image.Decode(bytes.NewReader(data)); err != nil {
		common.ApiErrorStatus(c, http.StatusBadRequest, common.NewMessage(siteLogoRequirements))
		return
	}

	name := fmt.Sprintf("%x.%s", sha256.Sum256(data), format)
	url := siteLogoURLPrefix + name
	if !siteLogoExists(url) {
		if err := writeSiteLogo(name, data); err != nil {
			common.SysError("saving site logo: " + err.Error())
			common.ApiErrorStatus(c, http.StatusInternalServerError, common.NewMessage("Could not save the logo."))
			return
		}
	}
	common.ApiSuccess(c, url)
}

func writeSiteLogo(name string, data []byte) error {
	if err := os.MkdirAll(siteLogoDirectory, 0750); err != nil {
		return err
	}
	file, err := os.CreateTemp(siteLogoDirectory, ".upload-*")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	_, err = file.Write(data)
	closeErr := file.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	return os.Rename(file.Name(), filepath.Join(siteLogoDirectory, name))
}

func GetSiteLogo(c *gin.Context) {
	name := c.Param("name")
	if !siteLogoExists(siteLogoURLPrefix + name) {
		c.Status(http.StatusNotFound)
		return
	}
	c.Header("Content-Type", "image/"+strings.TrimPrefix(filepath.Ext(name), "."))
	c.Header("X-Content-Type-Options", "nosniff")
	c.Header("Cache-Control", "public, max-age=31536000, immutable")
	c.File(filepath.Join(siteLogoDirectory, name))
}
