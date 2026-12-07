package controller

import (
	"bytes"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestSiteLogoUploadStoresAndServesLocalRasterImage(t *testing.T) {
	previousDir, err := os.Getwd()
	require.NoError(t, err)
	require.NoError(t, os.Chdir(t.TempDir()))
	t.Cleanup(func() { assert.NoError(t, os.Chdir(previousDir)) })

	var imageData bytes.Buffer
	source := image.NewRGBA(image.Rect(0, 0, 2, 2))
	source.Set(0, 0, color.NRGBA{R: 200, A: 255})
	require.NoError(t, png.Encode(&imageData, source))

	gin.SetMode(gin.TestMode)
	uploadResponse := httptest.NewRecorder()
	uploadContext, _ := gin.CreateTestContext(uploadResponse)
	uploadContext.Request = httptest.NewRequest(http.MethodPost, "/api/option/logo", bytes.NewReader(imageData.Bytes()))
	UploadSiteLogo(uploadContext)

	require.Equal(t, http.StatusOK, uploadResponse.Code)
	var uploadBody struct {
		Success bool   `json:"success"`
		Data    string `json:"data"`
	}
	require.NoError(t, json.Unmarshal(uploadResponse.Body.Bytes(), &uploadBody))
	require.True(t, uploadBody.Success)
	require.True(t, strings.HasPrefix(uploadBody.Data, siteLogoURLPrefix))
	require.FileExists(t, filepath.Join("site-assets", "logos", filepath.Base(uploadBody.Data)))

	imageResponse := httptest.NewRecorder()
	imageContext, _ := gin.CreateTestContext(imageResponse)
	imageContext.Request = httptest.NewRequest(http.MethodGet, uploadBody.Data, nil)
	imageContext.Params = gin.Params{{Key: "name", Value: filepath.Base(uploadBody.Data)}}
	GetSiteLogo(imageContext)

	assert.Equal(t, http.StatusOK, imageResponse.Code)
	assert.Equal(t, "image/png", imageResponse.Header().Get("Content-Type"))
	assert.Equal(t, "nosniff", imageResponse.Header().Get("X-Content-Type-Options"))
	assert.Equal(t, "public, max-age=31536000, immutable", imageResponse.Header().Get("Cache-Control"))
	assert.Equal(t, imageData.Bytes(), imageResponse.Body.Bytes())
}

func TestSiteLogoUploadRejectsSVGAndOversizedImages(t *testing.T) {
	gin.SetMode(gin.TestMode)
	tests := []struct {
		name string
		body []byte
	}{
		{name: "svg", body: []byte(`<svg xmlns="http://www.w3.org/2000/svg"/>`)},
		{name: "oversized", body: bytes.Repeat([]byte{0}, siteLogoMaxBytes+1)},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			response := httptest.NewRecorder()
			context, _ := gin.CreateTestContext(response)
			context.Request = httptest.NewRequest(http.MethodPost, "/api/option/logo", bytes.NewReader(test.body))
			UploadSiteLogo(context)
			assert.Equal(t, http.StatusBadRequest, response.Code)
		})
	}
}
