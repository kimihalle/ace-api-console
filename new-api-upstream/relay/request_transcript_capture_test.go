package relay

import (
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestExtractTranscriptResponseOpenAIJSONExcludesReasoningContent(t *testing.T) {
	body := []byte(`{"id":"resp_1","choices":[{"message":{"role":"assistant","content":"answer","reasoning_content":"hidden chain"}}],"usage":{"prompt_tokens":9,"completion_tokens":4}}`)

	output, summary, promptTokens, completionTokens, truncated := extractTranscriptResponse(body)

	assert.Equal(t, "answer", output)
	assert.Empty(t, summary)
	assert.Equal(t, 9, promptTokens)
	assert.Equal(t, 4, completionTokens)
	assert.False(t, truncated)
}

func TestExtractTranscriptResponseSSECapturesVisibleTextAndSummaryOnly(t *testing.T) {
	body := []byte("event: response.reasoning_summary_text.delta\ndata: {\"type\":\"response.reasoning_summary_text.delta\",\"delta\":\"brief summary\"}\n\n" +
		"event: response.output_text.delta\ndata: {\"type\":\"response.output_text.delta\",\"delta\":\"Hello\"}\n\n" +
		"data: {\"choices\":[{\"delta\":{\"content\":\" world\",\"reasoning_content\":\"private thought\"}}]}\n\n" +
		"data: {\"type\":\"response.completed\",\"response\":{\"output\":[{\"type\":\"reasoning\",\"summary\":[{\"type\":\"summary_text\",\"text\":\"brief summary\"}]},{\"type\":\"message\",\"content\":[{\"type\":\"output_text\",\"text\":\"Hello world\"}]}],\"usage\":{\"input_tokens\":2,\"output_tokens\":3}}}\n\n")

	output, summary, promptTokens, completionTokens, truncated := extractTranscriptResponse(body)

	assert.Equal(t, "Hello world", output)
	assert.Equal(t, "brief summary", summary)
	assert.Equal(t, 2, promptTokens)
	assert.Equal(t, 3, completionTokens)
	assert.False(t, truncated)
}

func TestExtractTranscriptResponseSSEAcceptsCRLFEventBoundaries(t *testing.T) {
	body := []byte("data: {\"type\":\"response.output_text.delta\",\"delta\":\"visible\"}\r\n\r\ndata: [DONE]\r\n\r\n")

	output, summary, _, _, _ := extractTranscriptResponse(body)

	assert.Equal(t, "visible", output)
	assert.Empty(t, summary)
}

func TestExtractTranscriptResponseGeminiSkipsThoughtParts(t *testing.T) {
	body := []byte(`{"candidates":[{"content":{"parts":[{"text":"visible answer"},{"text":"hidden thought","thought":true}]}}],"usageMetadata":{"promptTokenCount":3,"candidatesTokenCount":2}}`)

	output, summary, promptTokens, completionTokens, _ := extractTranscriptResponse(body)

	assert.Equal(t, "visible answer", output)
	assert.Empty(t, summary)
	assert.Equal(t, 3, promptTokens)
	assert.Equal(t, 2, completionTokens)
}

func TestTranscriptInputDropsAttachmentsAndReasoningFields(t *testing.T) {
	hiddenReasoning := "do not archive"
	request := &dto.GeneralOpenAIRequest{Messages: []dto.Message{{
		Role:             "user",
		Content:          []dto.MediaContent{{Type: dto.ContentTypeText, Text: "question"}, {Type: dto.ContentTypeImageURL, ImageUrl: map[string]any{"url": "data:image/png;base64,secret"}}},
		ReasoningContent: &hiddenReasoning,
	}}}

	messages, truncated := transcriptInputMessages(request)

	require.False(t, truncated)
	require.Len(t, messages, 1)
	assert.Equal(t, model.RequestTranscriptMessage{Role: "user", Content: "question"}, messages[0])
	encoded, err := common.Marshal(messages)
	require.NoError(t, err)
	assert.NotContains(t, string(encoded), "secret")
	assert.NotContains(t, string(encoded), "do not archive")
}

func TestRequestTranscriptStatusUsesVisibleText(t *testing.T) {
	tests := []struct {
		name    string
		hasErr  bool
		output  string
		summary string
		want    string
	}{
		{name: "success", want: model.RequestTranscriptStatusCompleted},
		{name: "error without assistant content", hasErr: true, want: model.RequestTranscriptStatusError},
		{name: "partial visible assistant output", hasErr: true, output: "partial", want: model.RequestTranscriptStatusPartial},
		{name: "partial visible summary", hasErr: true, summary: "summary", want: model.RequestTranscriptStatusPartial},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			assert.Equal(t, test.want, requestTranscriptStatus(test.hasErr, test.output, test.summary))
		})
	}
}

func TestBeginRequestTranscriptCaptureDoesNothingWhenDisabled(t *testing.T) {
	key := model.RequestTranscriptLoggingEnabledOption
	common.OptionMapRWMutex.Lock()
	original, existed := common.OptionMap[key]
	delete(common.OptionMap, key)
	common.OptionMapRWMutex.Unlock()
	t.Cleanup(func() {
		common.OptionMapRWMutex.Lock()
		defer common.OptionMapRWMutex.Unlock()
		if existed {
			common.OptionMap[key] = original
		} else {
			delete(common.OptionMap, key)
		}
	})

	recorder := httptest.NewRecorder()
	gin.SetMode(gin.TestMode)
	ctx, _ := gin.CreateTestContext(recorder)
	ctx.Request = httptest.NewRequest("POST", "/v1/chat/completions", nil)
	originalWriter := ctx.Writer
	info := &relaycommon.RelayInfo{Request: &dto.GeneralOpenAIRequest{}}

	capture := BeginRequestTranscriptCapture(ctx, info, types.RelayFormatOpenAI)

	assert.Nil(t, capture)
	assert.Same(t, originalWriter, ctx.Writer)
}
