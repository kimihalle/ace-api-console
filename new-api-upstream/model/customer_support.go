package model

import (
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
)

const (
	customerSupportQQOption       = "customer_support_qq"
	customerSupportWeChatOption   = "customer_support_wechat"
	customerSupportTelegramOption = "customer_support_telegram"
)

var customerSupportOptionLimits = map[string]int{
	customerSupportQQOption:       64,
	customerSupportWeChatOption:   128,
	customerSupportTelegramOption: 256,
}

func normalizeCustomerSupportOption(key, value string) (string, error) {
	limit, ok := customerSupportOptionLimits[key]
	if !ok {
		return value, nil
	}

	value = strings.TrimSpace(value)
	if utf8.RuneCountInString(value) > limit || strings.IndexFunc(value, unicode.IsControl) >= 0 || strings.ContainsAny(value, "\u2028\u2029") {
		return "", common.NewMessage(
			"Each customer support contact must be a single line with no more than {{max}} characters.",
			map[string]any{"max": limit},
		)
	}
	return value, nil
}

// GetCustomerSupportContacts returns only explicitly configured public contacts.
// Unknown options and invalid legacy values are intentionally never exposed.
func GetCustomerSupportContacts() map[string]string {
	common.OptionMapRWMutex.RLock()
	defer common.OptionMapRWMutex.RUnlock()

	contacts := make(map[string]string, len(customerSupportOptionLimits))
	for optionKey, publicKey := range map[string]string{
		customerSupportQQOption:       "qq",
		customerSupportWeChatOption:   "wechat",
		customerSupportTelegramOption: "telegram",
	} {
		value, err := normalizeCustomerSupportOption(optionKey, common.OptionMap[optionKey])
		if err == nil && value != "" {
			contacts[publicKey] = value
		}
	}
	return contacts
}
