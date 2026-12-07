/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { cleanup, render, screen } from '@testing-library/react'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { afterEach, expect, it } from 'vitest'

import type { RequestTranscriptDetail } from '../types'
import { TranscriptDetail } from '../components/transcript-details-dialog'

afterEach(cleanup)

function makeDetail(
  patch: Partial<RequestTranscriptDetail> = {}
): RequestTranscriptDetail {
  return {
    request_id: 'req-archive-1',
    user_id: 7,
    username: 'alice',
    model: 'text-model',
    created_at: 1_788_600_600,
    status: 'completed',
    input: [{ role: 'user', content: '<script>alert(1)</script>' }],
    output: '<b>visible output</b>',
    usage: { input_tokens: 8, output_tokens: 5 },
    is_stream: false,
    truncated: false,
    ...patch,
  }
}

async function renderDetails(detail: RequestTranscriptDetail) {
  const i18n = createInstance()
  await i18n.init({ lng: 'en', resources: { en: { translation: {} } } })
  return render(
    <I18nextProvider i18n={i18n}>
      <TranscriptDetail detail={detail} />
    </I18nextProvider>
  )
}

it('renders archived text literally and hides an absent reasoning summary', async () => {
  const { container } = await renderDetails(makeDetail())

  expect(screen.getByText('<script>alert(1)</script>')).toBeVisible()
  expect(screen.getByText('<b>visible output</b>')).toBeVisible()
  expect(container.querySelector('script')).toBeNull()
  expect(container.querySelector('b')).toBeNull()
  expect(
    screen.queryByText('Upstream-visible reasoning summary')
  ).not.toBeInTheDocument()
})

it('shows only the provided upstream-visible reasoning summary', async () => {
  await renderDetails(
    makeDetail({ reasoning_summary: 'A short user-visible summary.' })
  )

  expect(screen.getByText('Upstream-visible reasoning summary')).toBeVisible()
  expect(screen.getByText('A short user-visible summary.')).toBeVisible()
})
