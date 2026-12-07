package relay

import (
	"bytes"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/gin-gonic/gin"
)

const (
	maxTranscriptInputBytes            = 32 * 1024
	maxTranscriptOutputBytes           = 48 * 1024
	maxTranscriptSummaryBytes          = 16 * 1024
	maxTranscriptBodyBytes             = 128 * 1024
	maxTranscriptMessages              = 128
	requestTranscriptCaptureContextKey = "request_transcript_capture"
)

type transcriptMessage = model.RequestTranscriptMessage

type requestTranscriptCapture struct {
	mu        sync.Mutex
	body      []byte
	truncated bool
	inputJSON string
	inputCut  bool
	startedAt int64
}

type transcriptCaptureWriter struct {
	gin.ResponseWriter
	capture *requestTranscriptCapture
}

func (w *transcriptCaptureWriter) Write(data []byte) (int, error) {
	n, err := w.ResponseWriter.Write(data)
	if n > 0 {
		w.capture.append(data[:n])
	}
	return n, err
}

func (w *transcriptCaptureWriter) WriteString(value string) (int, error) {
	n, err := w.ResponseWriter.WriteString(value)
	if n > 0 {
		w.capture.append([]byte(value[:n]))
	}
	return n, err
}

// BeginRequestTranscriptCapture installs a bounded writer tap for supported
// text-generation protocols. It records only after the server-side option is
// enabled; auth headers, cookies, API keys, and request body bytes are never
// copied into the archive.
func BeginRequestTranscriptCapture(c *gin.Context, info *relaycommon.RelayInfo, format types.RelayFormat) *requestTranscriptCapture {
	if c == nil || info == nil || !model.RequestTranscriptLoggingEnabled() || !supportsTranscriptCapture(format) || !supportsTranscriptRequest(info.Request) {
		return nil
	}
	messages, truncated := transcriptInputMessages(info.Request)
	inputJSON, inputTruncated := encodeTranscriptMessages(messages)
	returning := &requestTranscriptCapture{
		inputJSON: inputJSON,
		inputCut:  truncated || inputTruncated,
		startedAt: common.GetTimestamp(),
	}
	c.Writer = &transcriptCaptureWriter{ResponseWriter: c.Writer, capture: returning}
	c.Set(requestTranscriptCaptureContextKey, returning)
	return returning
}

func updateRequestTranscriptInput(c *gin.Context, request any) {
	if c == nil {
		return
	}
	value, exists := c.Get(requestTranscriptCaptureContextKey)
	if !exists {
		return
	}
	capture, ok := value.(*requestTranscriptCapture)
	if !ok || capture == nil {
		return
	}
	messages, truncated := transcriptInputMessages(request)
	inputJSON, inputTruncated := encodeTranscriptMessages(messages)
	capture.mu.Lock()
	capture.inputJSON = inputJSON
	capture.inputCut = truncated || inputTruncated
	capture.mu.Unlock()
}

func supportsTranscriptCapture(format types.RelayFormat) bool {
	switch format {
	case types.RelayFormatOpenAI, types.RelayFormatOpenAIResponses, types.RelayFormatOpenAIResponsesCompaction, types.RelayFormatClaude, types.RelayFormatGemini:
		return true
	default:
		return false
	}
}

func supportsTranscriptRequest(request dto.Request) bool {
	switch request.(type) {
	case *dto.GeneralOpenAIRequest, *dto.OpenAIResponsesRequest, *dto.OpenAIResponsesCompactionRequest, *dto.ClaudeRequest, *dto.GeminiChatRequest:
		return true
	default:
		return false
	}
}

func requestTranscriptStatus(hasError bool, output, summary string) string {
	if !hasError {
		return model.RequestTranscriptStatusCompleted
	}
	if output != "" || summary != "" {
		return model.RequestTranscriptStatusPartial
	}
	return model.RequestTranscriptStatusError
}

func (capture *requestTranscriptCapture) append(data []byte) {
	if capture == nil || len(data) == 0 {
		return
	}
	capture.mu.Lock()
	defer capture.mu.Unlock()
	remaining := maxTranscriptBodyBytes - len(capture.body)
	if remaining <= 0 {
		capture.truncated = true
		return
	}
	if len(data) > remaining {
		data = data[:remaining]
		capture.truncated = true
	}
	capture.body = append(capture.body, data...)
}

// Finish persists once after the retry loop has settled. Only text that was
// emitted through the client-facing writer is extracted from the response.
func (capture *requestTranscriptCapture) Finish(c *gin.Context, info *relaycommon.RelayInfo, apiErr *types.NewAPIError) {
	if capture == nil || c == nil || info == nil {
		return
	}
	capture.mu.Lock()
	body := bytes.Clone(capture.body)
	truncated := capture.truncated || capture.inputCut
	capture.mu.Unlock()

	output, summary, promptTokens, completionTokens, responseTruncated := extractTranscriptResponse(body)
	truncated = truncated || responseTruncated
	if len(output) > maxTranscriptOutputBytes {
		output = truncateTranscriptText(output, maxTranscriptOutputBytes)
		truncated = true
	}
	if len(summary) > maxTranscriptSummaryBytes {
		summary = truncateTranscriptText(summary, maxTranscriptSummaryBytes)
		truncated = true
	}

	status := requestTranscriptStatus(apiErr != nil, output, summary)

	requestID := info.RequestId
	if requestID == "" {
		requestID = common.GetContextKeyString(c, common.RequestIdKey)
	}
	if requestID == "" {
		return
	}
	createdAt := transcriptCreatedAt(capture.startedAt)
	transcript := &model.RequestTranscript{
		RequestID:        requestID,
		UserID:           info.UserId,
		Username:         c.GetString("username"),
		ModelName:        info.OriginModelName,
		CreatedAt:        createdAt,
		Status:           status,
		InputJSON:        capture.inputJSON,
		OutputText:       output,
		ReasoningSummary: summary,
		PromptTokens:     promptTokens,
		CompletionTokens: completionTokens,
		IsStream:         info.IsStream,
		Truncated:        truncated,
	}
	if err := model.SaveRequestTranscript(transcript); err != nil {
		logger.LogError(c, common.LogText("failed to save request transcript: %v", err))
	}
}

func encodeTranscriptMessages(messages []transcriptMessage) (string, bool) {
	if len(messages) > maxTranscriptMessages {
		messages = messages[:maxTranscriptMessages]
		truncated := true
		return encodeTranscriptMessagesBounded(messages, truncated)
	}
	return encodeTranscriptMessagesBounded(messages, false)
}

func encodeTranscriptMessagesBounded(messages []transcriptMessage, truncated bool) (string, bool) {
	contentRemaining := maxTranscriptInputBytes / 2
	limited := make([]transcriptMessage, 0, len(messages))
	for _, message := range messages {
		if contentRemaining <= 0 {
			truncated = true
			break
		}
		if len(message.Content) > contentRemaining {
			message.Content = truncateTranscriptText(message.Content, contentRemaining)
			truncated = true
		}
		contentRemaining -= len(message.Content)
		limited = append(limited, message)
	}
	for {
		encoded, err := common.Marshal(limited)
		if err != nil {
			return "[]", true
		}
		if len(encoded) <= maxTranscriptInputBytes {
			return string(encoded), truncated
		}
		truncated = true
		if len(limited) == 0 {
			return "[]", true
		}
		last := &limited[len(limited)-1]
		excess := len(encoded) - maxTranscriptInputBytes
		if len(last.Content) <= excess {
			limited = limited[:len(limited)-1]
			continue
		}
		last.Content = truncateTranscriptText(last.Content, len(last.Content)-excess)
	}
}

func transcriptInputMessages(request any) ([]transcriptMessage, bool) {
	messages := make([]transcriptMessage, 0)
	appendText := func(role, text string) {
		if text == "" {
			return
		}
		messages = append(messages, transcriptMessage{Role: normalizeTranscriptRole(role), Content: text})
	}

	switch request := request.(type) {
	case *dto.GeneralOpenAIRequest:
		appendOpenAIRequestMessages(&messages, request, appendText)
	case dto.GeneralOpenAIRequest:
		appendOpenAIRequestMessages(&messages, &request, appendText)
	case *dto.OpenAIResponsesRequest:
		appendOpenAIResponsesMessages(&messages, request, appendText)
	case dto.OpenAIResponsesRequest:
		appendOpenAIResponsesMessages(&messages, &request, appendText)
	case *dto.OpenAIResponsesCompactionRequest:
		appendText("system", rawTranscriptText(request.Instructions))
		var input any
		if len(request.Input) > 0 && common.Unmarshal(request.Input, &input) == nil {
			appendResponsesInput(&messages, input)
		}
	case dto.OpenAIResponsesCompactionRequest:
		appendText("system", rawTranscriptText(request.Instructions))
		var input any
		if len(request.Input) > 0 && common.Unmarshal(request.Input, &input) == nil {
			appendResponsesInput(&messages, input)
		}
	case *dto.ClaudeRequest:
		appendClaudeMessages(&messages, request, appendText)
	case dto.ClaudeRequest:
		appendClaudeMessages(&messages, &request, appendText)
	case *dto.GeminiChatRequest:
		appendGeminiMessages(&messages, request, appendText)
	case dto.GeminiChatRequest:
		appendGeminiMessages(&messages, &request, appendText)
	default:
		return nil, false
	}
	messages, truncated := boundTranscriptMessages(messages)
	return messages, truncated
}

func appendOpenAIRequestMessages(messages *[]transcriptMessage, request *dto.GeneralOpenAIRequest, appendText func(string, string)) {
	for _, message := range request.Messages {
		appendText(message.Role, openAIMessageText(message))
	}
	if len(*messages) == 0 {
		appendText("user", simpleTranscriptText(request.Prompt))
	}
}

func appendOpenAIResponsesMessages(messages *[]transcriptMessage, request *dto.OpenAIResponsesRequest, appendText func(string, string)) {
	appendText("system", rawTranscriptText(request.Instructions))
	var input any
	if len(request.Input) > 0 && common.Unmarshal(request.Input, &input) == nil {
		appendResponsesInput(messages, input)
	}
}

func appendClaudeMessages(messages *[]transcriptMessage, request *dto.ClaudeRequest, appendText func(string, string)) {
	appendText("system", claudeSystemText(request))
	for _, message := range request.Messages {
		appendText(message.Role, message.GetStringContent())
	}
	if len(*messages) == 0 {
		appendText("user", request.Prompt)
	}
}

func appendGeminiMessages(messages *[]transcriptMessage, request *dto.GeminiChatRequest, appendText func(string, string)) {
	if request.SystemInstructions != nil {
		appendText("system", geminiContentText(request.SystemInstructions))
	}
	for _, content := range request.Contents {
		appendText(content.Role, geminiPartsText(content.Parts))
	}
}

func openAIMessageText(message dto.Message) string {
	if message.IsStringContent() {
		if text, ok := message.Content.(string); ok {
			return text
		}
	}
	var text strings.Builder
	for _, part := range message.ParseContent() {
		if part.Type == dto.ContentTypeText {
			text.WriteString(part.Text)
		}
	}
	return text.String()
}

func claudeSystemText(request *dto.ClaudeRequest) string {
	if request.IsStringSystem() {
		return request.GetStringSystem()
	}
	var text strings.Builder
	for _, part := range request.ParseSystem() {
		if part.Type == dto.ContentTypeText {
			text.WriteString(part.GetText())
		}
	}
	return text.String()
}

func geminiContentText(content *dto.GeminiChatContent) string {
	if content == nil {
		return ""
	}
	return geminiPartsText(content.Parts)
}

func geminiPartsText(parts []dto.GeminiPart) string {
	var text strings.Builder
	for _, part := range parts {
		if !part.Thought {
			text.WriteString(part.Text)
		}
	}
	return text.String()
}

func appendResponsesInput(messages *[]transcriptMessage, input any) {
	switch value := input.(type) {
	case string:
		if value != "" {
			*messages = append(*messages, transcriptMessage{Role: "user", Content: value})
		}
	case []any:
		for _, rawItem := range value {
			item, ok := rawItem.(map[string]any)
			if !ok {
				continue
			}
			typeName, _ := item["type"].(string)
			role, _ := item["role"].(string)
			content := ""
			if typeName == "message" {
				content = simpleTranscriptText(item["content"])
			} else if typeName == "function_call" || typeName == "custom_tool_call" {
				content = simpleTranscriptText(item["arguments"])
				if content == "" {
					content = simpleTranscriptText(item["input"])
				}
				role = "assistant"
			} else if typeName == "function_call_output" || typeName == "custom_tool_call_output" || typeName == "local_shell_call_output" {
				content = simpleTranscriptText(item["output"])
				role = "tool"
			}
			if content != "" {
				*messages = append(*messages, transcriptMessage{Role: normalizeTranscriptRole(role), Content: content})
			}
		}
	}
}

func simpleTranscriptText(value any) string {
	switch value := value.(type) {
	case string:
		return value
	case []any:
		var text strings.Builder
		for _, rawPart := range value {
			part, ok := rawPart.(map[string]any)
			if !ok {
				continue
			}
			typeName, _ := part["type"].(string)
			if typeName == "input_text" || typeName == "output_text" || typeName == "text" {
				if partText, ok := part["text"].(string); ok {
					text.WriteString(partText)
				}
			}
		}
		return text.String()
	default:
		return ""
	}
}

func rawTranscriptText(raw common.RawMessage) string {
	var value any
	if len(raw) == 0 || common.Unmarshal(raw, &value) != nil {
		return ""
	}
	return simpleTranscriptText(value)
}

func boundTranscriptMessages(messages []transcriptMessage) ([]transcriptMessage, bool) {
	if len(messages) <= maxTranscriptMessages {
		return messages, false
	}
	return messages[:maxTranscriptMessages], true
}

func normalizeTranscriptRole(role string) string {
	switch role {
	case "system", "developer", "assistant", "tool":
		return role
	case "model":
		return "assistant"
	case "user":
		return role
	default:
		return "user"
	}
}

func truncateTranscriptText(text string, maxBytes int) string {
	if maxBytes <= 0 || len(text) <= maxBytes {
		if maxBytes <= 0 {
			return ""
		}
		return text
	}
	cut := maxBytes
	for cut > 0 && !utf8.RuneStart(text[cut]) {
		cut--
	}
	return text[:cut]
}

type transcriptResponse struct {
	OutputText       string
	ReasoningSummary string
	PromptTokens     int
	CompletionTokens int
	Truncated        bool
}

func extractTranscriptResponse(body []byte) (string, string, int, int, bool) {
	var response transcriptResponse
	if bytes.Contains(body, []byte("data:")) {
		extractTranscriptSSE(body, &response)
	} else {
		var payload map[string]any
		if common.Unmarshal(body, &payload) == nil {
			extractTranscriptJSON(payload, &response)
		}
	}
	output := truncateTranscriptText(response.OutputText, maxTranscriptOutputBytes)
	summary := truncateTranscriptText(response.ReasoningSummary, maxTranscriptSummaryBytes)
	if len(response.OutputText) > len(output) || len(response.ReasoningSummary) > len(summary) {
		response.Truncated = true
	}
	return output, summary, response.PromptTokens, response.CompletionTokens, response.Truncated
}

func extractTranscriptSSE(body []byte, response *transcriptResponse) {
	body = bytes.ReplaceAll(body, []byte("\r\n"), []byte("\n"))
	var outputDeltas, outputSnapshots, summaryDeltas, summarySnapshots strings.Builder
	for _, block := range bytes.Split(body, []byte("\n\n")) {
		var data strings.Builder
		for line := range strings.SplitSeq(string(block), "\n") {
			line = strings.TrimSuffix(line, "\r")
			if strings.HasPrefix(line, "data:") {
				value := strings.TrimPrefix(line, "data:")
				if strings.HasPrefix(value, " ") {
					value = value[1:]
				}
				if data.Len() > 0 {
					data.WriteByte('\n')
				}
				data.WriteString(value)
			}
		}
		if data.Len() == 0 || data.String() == "[DONE]" {
			continue
		}
		var payload map[string]any
		if common.Unmarshal([]byte(data.String()), &payload) != nil {
			continue
		}
		extractTranscriptUsage(payload, response)
		if nested, ok := payload["response"].(map[string]any); ok {
			nestedResponse := transcriptResponse{}
			extractTranscriptJSON(nested, &nestedResponse)
			outputSnapshots.WriteString(nestedResponse.OutputText)
			summarySnapshots.WriteString(nestedResponse.ReasoningSummary)
			if nestedResponse.PromptTokens > 0 {
				response.PromptTokens = nestedResponse.PromptTokens
			}
			if nestedResponse.CompletionTokens > 0 {
				response.CompletionTokens = nestedResponse.CompletionTokens
			}
		}
		kind, _ := payload["type"].(string)
		switch kind {
		case "response.output_text.delta":
			appendTranscriptBuilderString(&outputDeltas, payload["delta"])
		case "response.output_text.done":
			appendTranscriptBuilderString(&outputSnapshots, payload["text"])
		case "response.reasoning_summary_text.delta":
			appendTranscriptBuilderString(&summaryDeltas, payload["delta"])
		case "response.reasoning_summary_text.done":
			appendTranscriptBuilderString(&summarySnapshots, payload["text"])
		case "response.reasoning_summary_part.done":
			if part, ok := payload["part"].(map[string]any); ok && part["type"] == "summary_text" {
				appendTranscriptBuilderString(&summarySnapshots, part["text"])
			}
		case "content_block_start":
			if block, ok := payload["content_block"].(map[string]any); ok && block["type"] == "text" {
				appendTranscriptBuilderString(&outputDeltas, block["text"])
			}
		case "content_block_delta":
			if delta, ok := payload["delta"].(map[string]any); ok && delta["type"] == "text_delta" {
				appendTranscriptBuilderString(&outputDeltas, delta["text"])
			}
		}
		if choices, ok := payload["choices"].([]any); ok {
			for _, rawChoice := range choices {
				choice, ok := rawChoice.(map[string]any)
				if !ok {
					continue
				}
				if delta, ok := choice["delta"].(map[string]any); ok {
					appendTranscriptBuilderString(&outputDeltas, delta["content"])
				}
			}
		}
		if _, ok := payload["candidates"]; ok {
			candidateResponse := transcriptResponse{}
			extractTranscriptJSON(payload, &candidateResponse)
			outputSnapshots.WriteString(candidateResponse.OutputText)
		}
	}
	if outputDeltas.Len() > 0 {
		response.OutputText += outputDeltas.String()
	} else if outputSnapshots.Len() > 0 {
		response.OutputText += outputSnapshots.String()
	}
	if summaryDeltas.Len() > 0 {
		response.ReasoningSummary += summaryDeltas.String()
	} else if summarySnapshots.Len() > 0 {
		response.ReasoningSummary += summarySnapshots.String()
	}
}

func extractTranscriptJSON(payload map[string]any, response *transcriptResponse) {
	extractTranscriptUsage(payload, response)
	if choices, ok := payload["choices"].([]any); ok {
		for _, rawChoice := range choices {
			choice, ok := rawChoice.(map[string]any)
			if !ok {
				continue
			}
			message, ok := choice["message"].(map[string]any)
			if ok {
				appendTranscriptContent(&response.OutputText, message["content"])
			} else {
				appendTranscriptString(&response.OutputText, choice["text"])
			}
		}
	}
	if content, ok := payload["content"].([]any); ok {
		appendTextContentBlocks(&response.OutputText, content)
	}
	if candidates, ok := payload["candidates"].([]any); ok {
		for _, rawCandidate := range candidates {
			candidate, ok := rawCandidate.(map[string]any)
			if !ok {
				continue
			}
			content, ok := candidate["content"].(map[string]any)
			if !ok {
				continue
			}
			parts, ok := content["parts"].([]any)
			if !ok {
				continue
			}
			for _, rawPart := range parts {
				part, ok := rawPart.(map[string]any)
				if !ok || part["thought"] == true {
					continue
				}
				appendTranscriptString(&response.OutputText, part["text"])
			}
		}
	}
	if output, ok := payload["output"].([]any); ok {
		for _, rawItem := range output {
			item, ok := rawItem.(map[string]any)
			if !ok {
				continue
			}
			switch item["type"] {
			case "message":
				if content, ok := item["content"].([]any); ok {
					appendTextContentBlocks(&response.OutputText, content)
				}
			case "reasoning":
				if summary, ok := item["summary"].([]any); ok {
					for _, rawPart := range summary {
						part, ok := rawPart.(map[string]any)
						if ok && part["type"] == "summary_text" {
							appendTranscriptString(&response.ReasoningSummary, part["text"])
						}
					}
				}
			}
		}
	}
}

func appendTextContentBlocks(output *string, content []any) {
	for _, rawPart := range content {
		part, ok := rawPart.(map[string]any)
		if !ok {
			continue
		}
		typeName, _ := part["type"].(string)
		if typeName == "text" || typeName == "output_text" {
			appendTranscriptString(output, part["text"])
		}
	}
}

func appendTranscriptContent(output *string, content any) {
	switch value := content.(type) {
	case string:
		appendTranscriptString(output, value)
	case []any:
		appendTextContentBlocks(output, value)
	}
}

func appendTranscriptString(output *string, value any) {
	if text, ok := value.(string); ok && text != "" {
		*output += text
	}
}

func appendTranscriptBuilderString(output *strings.Builder, value any) {
	if text, ok := value.(string); ok && text != "" {
		output.WriteString(text)
	}
}

func extractTranscriptUsage(payload map[string]any, response *transcriptResponse) {
	usage, ok := payload["usage"].(map[string]any)
	if !ok {
		usage, ok = payload["usageMetadata"].(map[string]any)
	}
	if !ok {
		return
	}
	response.PromptTokens = firstTranscriptInt(usage, "prompt_tokens", "input_tokens", "promptTokenCount")
	response.CompletionTokens = firstTranscriptInt(usage, "completion_tokens", "output_tokens", "candidatesTokenCount")
}

func firstTranscriptInt(values map[string]any, keys ...string) int {
	for _, key := range keys {
		switch value := values[key].(type) {
		case float64:
			return int(value)
		case int:
			return value
		}
	}
	return 0
}

func transcriptCreatedAt(startedAt int64) int64 {
	if startedAt != 0 {
		return startedAt
	}
	return time.Now().Unix()
}
