package model

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/require"
)

func TestInsertGeneratesFourCharacterAffCode(t *testing.T) {
	setupUserUpdateTestState(t)
	user := &User{
		Username: "four-char-aff-code",
		Role:     common.RoleCommonUser,
		Status:   common.UserStatusEnabled,
		Group:    "default",
	}

	require.NoError(t, user.Insert(0))
	require.Len(t, user.AffCode, defaultAffCodeLength)
	require.True(t, hasMixedAffCodeCharacters(user.AffCode), "generated invitation codes must contain a letter and a digit")

	var stored User
	require.NoError(t, DB.Select("id", "aff_code").First(&stored, user.Id).Error)
	require.Equal(t, user.AffCode, stored.AffCode)
}

func TestGeneratedAffCodeRequiresLettersAndDigits(t *testing.T) {
	candidates := []string{"ABcd", "1234", "A1bc"}
	index := 0
	code := generateMixedAffCodeWith(func() string {
		candidate := candidates[index]
		index++
		return candidate
	})

	require.Equal(t, "A1bc", code)
	require.Equal(t, 3, index)
}

func TestGenerateUniqueAffCodeRetriesExistingCandidate(t *testing.T) {
	setupUserUpdateTestState(t)
	require.NoError(t, DB.Create(&User{Username: "existing-code", AffCode: "T4KE"}).Error)

	candidates := []string{"T4KE", "S1Fe"}
	index := 0
	code, err := generateUniqueAffCodeWith(DB, func() string {
		candidate := candidates[index]
		index++
		return candidate
	})
	require.NoError(t, err)
	require.Equal(t, "S1Fe", code)
	require.Equal(t, 2, index)
}

func TestEnsureUserAffCodeGeneratesForBlankAndPreservesLegacy(t *testing.T) {
	setupUserUpdateTestState(t)
	emptyCodeUser := User{Username: "legacy-empty-code"}
	require.NoError(t, DB.Create(&emptyCodeUser).Error)

	generated, err := EnsureUserAffCode(emptyCodeUser.Id)
	require.NoError(t, err)
	require.Len(t, generated, defaultAffCodeLength)

	repeated, err := EnsureUserAffCode(emptyCodeUser.Id)
	require.NoError(t, err)
	require.Equal(t, generated, repeated)

	legacyUser := User{Username: "legacy-long-code", AffCode: "OLD-CODE-123"}
	require.NoError(t, DB.Create(&legacyUser).Error)

	legacy, err := EnsureUserAffCode(legacyUser.Id)
	require.NoError(t, err)
	require.Equal(t, "OLD-CODE-123", legacy)
	var stored User
	require.NoError(t, DB.Select("id", "aff_code").First(&stored, legacyUser.Id).Error)
	require.Equal(t, "OLD-CODE-123", stored.AffCode)
}
