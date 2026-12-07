package common

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// LoadOrCreatePersistentSecret loads a stable secret from disk or creates one
// once. The caller should use an explicit environment secret in multi-node or
// production deployments; this file-backed fallback is intended for a single
// instance with a persistent data volume.
func LoadOrCreatePersistentSecret(path string) (string, bool, error) {
	path = strings.TrimSpace(path)
	if path == "" {
		return "", false, errors.New("secret file path is empty")
	}
	if secret, err := readPersistentSecret(path); err == nil {
		return secret, false, nil
	} else if !errors.Is(err, os.ErrNotExist) {
		return "", false, err
	}

	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return "", false, fmt.Errorf("create secret directory: %w", err)
	}
	key := make([]byte, 32)
	if _, err := rand.Read(key); err != nil {
		return "", false, fmt.Errorf("generate persistent secret: %w", err)
	}
	secret := hex.EncodeToString(key)
	file, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if errors.Is(err, os.ErrExist) {
		// Another process may have initialized the shared file concurrently.
		secret, readErr := readPersistentSecret(path)
		return secret, false, readErr
	}
	if err != nil {
		return "", false, fmt.Errorf("create persistent secret: %w", err)
	}
	if _, err := file.WriteString(secret + "\n"); err != nil {
		_ = file.Close()
		_ = os.Remove(path)
		return "", false, fmt.Errorf("write persistent secret: %w", err)
	}
	if err := file.Sync(); err != nil {
		_ = file.Close()
		return "", false, fmt.Errorf("sync persistent secret: %w", err)
	}
	if err := file.Close(); err != nil {
		return "", false, fmt.Errorf("close persistent secret: %w", err)
	}
	return secret, true, nil
}

func readPersistentSecret(path string) (string, error) {
	contents, err := os.ReadFile(path)
	if err != nil {
		return "", err
	}
	secret := strings.TrimSpace(string(contents))
	if secret == "" {
		return "", fmt.Errorf("persistent secret file %q is empty", path)
	}
	return secret, nil
}
