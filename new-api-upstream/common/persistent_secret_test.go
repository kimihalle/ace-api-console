package common

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestLoadOrCreatePersistentSecretIsStable(t *testing.T) {
	path := filepath.Join(t.TempDir(), "private", "session.secret")
	first, created, err := LoadOrCreatePersistentSecret(path)
	require.NoError(t, err)
	require.True(t, created)
	require.Len(t, first, 64)
	second, created, err := LoadOrCreatePersistentSecret(path)
	require.NoError(t, err)
	require.False(t, created)
	require.Equal(t, first, second, "restarting must reuse the same signing secret")
	info, err := os.Stat(path)
	require.NoError(t, err)
	if runtime.GOOS != "windows" && info.Mode().Perm()&0077 != 0 {
		t.Fatalf("secret permissions are too broad: %o", info.Mode().Perm())
	}
}

func TestLoadOrCreatePersistentSecretRejectsEmptyExistingFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "empty.secret")
	require.NoError(t, os.WriteFile(path, nil, 0600))
	_, _, err := LoadOrCreatePersistentSecret(path)
	require.Error(t, err)
}
