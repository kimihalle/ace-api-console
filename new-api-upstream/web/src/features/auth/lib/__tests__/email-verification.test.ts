/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { describe, expect, it } from 'vitest'

import { normalizeEmailVerificationCode } from '../email-verification'

describe('normalizeEmailVerificationCode', () => {
  it('accepts hexadecimal letters and digits regardless of case', () => {
    expect(normalizeEmailVerificationCode('A1b2C3')).toBe('a1b2c3')
  })

  it('ignores separators and limits the result to six hexadecimal characters', () => {
    expect(normalizeEmailVerificationCode('A1-B2 C3D')).toBe('a1b2c3')
  })
})
