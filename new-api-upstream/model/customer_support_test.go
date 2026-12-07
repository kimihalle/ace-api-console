package model

import (
	"path/filepath"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestGetCustomerSupportContactsExposesOnlyConfiguredValidContacts(t *testing.T) {
	common.OptionMapRWMutex.Lock()
	previous := common.OptionMap
	common.OptionMap = map[string]string{
		customerSupportQQOption:       "  10001  ",
		customerSupportWeChatOption:   "help\nadmin",
		customerSupportTelegramOption: "",
		"SMTPAccount":                 "private@example.test",
	}
	common.OptionMapRWMutex.Unlock()
	t.Cleanup(func() {
		common.OptionMapRWMutex.Lock()
		common.OptionMap = previous
		common.OptionMapRWMutex.Unlock()
	})

	require.Equal(t, map[string]string{"qq": "10001"}, GetCustomerSupportContacts())
}

func TestNormalizeCustomerSupportOptionTrimsAndValidatesSingleLineValues(t *testing.T) {
	value, err := normalizeCustomerSupportOption(customerSupportWeChatOption, "  contact-id  ")
	require.NoError(t, err)
	require.Equal(t, "contact-id", value)

	_, err = normalizeCustomerSupportOption(customerSupportTelegramOption, "@support\n@admin")
	require.EqualError(t, err, "Each customer support contact must be a single line with no more than 256 characters.")

	_, err = normalizeCustomerSupportOption(customerSupportQQOption, "12345678901234567890123456789012345678901234567890123456789012345")
	require.EqualError(t, err, "Each customer support contact must be a single line with no more than 64 characters.")
}

func TestUpdateCustomerSupportOptionPersistsNormalizedValues(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "customer-support.db")), &gorm.Config{})
	require.NoError(t, err)
	sqlDB, err := db.DB()
	require.NoError(t, err)
	t.Cleanup(func() { _ = sqlDB.Close() })
	require.NoError(t, db.AutoMigrate(&Option{}))

	previousDB := DB
	previousOptions := common.OptionMap
	DB = db
	common.OptionMapRWMutex.Lock()
	common.OptionMap = map[string]string{}
	common.OptionMapRWMutex.Unlock()
	t.Cleanup(func() {
		DB = previousDB
		common.OptionMapRWMutex.Lock()
		common.OptionMap = previousOptions
		common.OptionMapRWMutex.Unlock()
	})

	require.NoError(t, UpdateOption(customerSupportQQOption, " 10001 "))
	var stored Option
	require.NoError(t, db.First(&stored, "key = ?", customerSupportQQOption).Error)
	require.Equal(t, "10001", stored.Value)

	err = UpdateOption(customerSupportQQOption, "10001\nmalicious")
	require.EqualError(t, err, "Each customer support contact must be a single line with no more than 64 characters.")
	require.NoError(t, db.First(&stored, "key = ?", customerSupportQQOption).Error)
	require.Equal(t, "10001", stored.Value)
}
