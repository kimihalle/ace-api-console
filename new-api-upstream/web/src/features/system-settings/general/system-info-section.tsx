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
import { zodResolver } from '@hookform/resolvers/zod'
import type { TFunction } from 'i18next'
import { useEffect, useRef, useState } from 'react'
import type { Resolver } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import * as z from 'zod'

import { Button } from '@/components/ui/button'
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'

import { uploadSiteLogo } from '../api'
import { FormDirtyIndicator } from '../components/form-dirty-indicator'
import { FormNavigationGuard } from '../components/form-navigation-guard'
import {
  SettingsForm,
  SettingsFormGrid,
  SettingsFormGridItem,
} from '../components/settings-form-layout'
import { SettingsPageFormActions } from '../components/settings-page-context'
import { SettingsSection } from '../components/settings-section'
import { useSettingsForm } from '../hooks/use-settings-form'
import { useUpdateOption } from '../hooks/use-update-option'
import { isValidTaskPublicAddress } from './task-public-address'

const _systemInfoSchema = z.object({
  SystemName: z.string().min(1),
  ServerAddress: z.string().optional(),
  TaskPublicAddress: z.string().refine(isValidTaskPublicAddress),
  customer_support_qq: z.string(),
  customer_support_wechat: z.string(),
  customer_support_telegram: z.string(),
  Logo: z.string().optional(),
  CompactLogo: z.string().optional(),
  Favicon: z.string().url().optional().or(z.literal('')),
  Footer: z.string().optional(),
  About: z.string().optional(),
  HomePageContent: z.string().optional(),
  general_setting: z.object({
    docs_link: z.string(),
  }),
  legal: z.object({
    user_agreement: z.string().optional(),
    privacy_policy: z.string().optional(),
  }),
})

type SystemInfoFormValues = z.infer<typeof _systemInfoSchema>

type SystemInfoSectionProps = {
  defaultValues: SystemInfoFormValues
}

function normalizeValue(value: unknown): string {
  if (value === undefined || value === null) return ''
  return typeof value === 'string' ? value : String(value)
}

function customerSupportContactSchema(maxLength: number, t: TFunction) {
  const contactError = {
    error: () =>
      t(
        'Each customer support contact must be a single line with no more than {{max}} characters.',
        { max: maxLength }
      ),
  }

  return z
    .string()
    .max(maxLength, contactError)
    .refine(
      (value) =>
        ![...value].some((character) => {
          const codePoint = character.codePointAt(0) ?? 0
          return (
            codePoint < 0x20 ||
            codePoint === 0x7f ||
            codePoint === 0x2028 ||
            codePoint === 0x2029
          )
        }),
      contactError
    )
}

export function SystemInfoSection({ defaultValues }: SystemInfoSectionProps) {
  const { t } = useTranslation()
  const updateOption = useUpdateOption()
  const logoInputRef = useRef<HTMLInputElement>(null)
  const compactLogoInputRef = useRef<HTMLInputElement>(null)
  const [pendingLogo, setPendingLogo] = useState<{
    file: File
    url: string
  } | null>(null)
  const [pendingCompactLogo, setPendingCompactLogo] = useState<{
    file: File
    url: string
  } | null>(null)
  useEffect(() => {
    return () => {
      if (pendingLogo) URL.revokeObjectURL(pendingLogo.url)
      if (pendingCompactLogo) URL.revokeObjectURL(pendingCompactLogo.url)
    }
  }, [pendingLogo, pendingCompactLogo])

  const normalizedDefaults: SystemInfoFormValues = {
    SystemName: normalizeValue(defaultValues.SystemName),
    ServerAddress: normalizeValue(defaultValues.ServerAddress),
    TaskPublicAddress: normalizeValue(defaultValues.TaskPublicAddress),
    customer_support_qq: normalizeValue(defaultValues.customer_support_qq),
    customer_support_wechat: normalizeValue(
      defaultValues.customer_support_wechat
    ),
    customer_support_telegram: normalizeValue(
      defaultValues.customer_support_telegram
    ),
    Logo: normalizeValue(defaultValues.Logo),
    CompactLogo: normalizeValue(defaultValues.CompactLogo),
    Favicon: normalizeValue(defaultValues.Favicon),
    Footer: normalizeValue(defaultValues.Footer),
    About: normalizeValue(defaultValues.About),
    HomePageContent: normalizeValue(defaultValues.HomePageContent),
    general_setting: {
      docs_link: normalizeValue(defaultValues.general_setting?.docs_link),
    },
    legal: {
      user_agreement: normalizeValue(defaultValues.legal?.user_agreement),
      privacy_policy: normalizeValue(defaultValues.legal?.privacy_policy),
    },
  }

  const systemInfoSchemaWithI18n = z.object({
    SystemName: z.string().min(1, {
      error: () => t('System name is required'),
    }),
    ServerAddress: z.string().optional(),
    TaskPublicAddress: z.string().refine(isValidTaskPublicAddress, {
      error: () =>
        t(
          'Enter an absolute HTTP(S) URL without credentials, query parameters, or fragments'
        ),
    }),
    customer_support_qq: customerSupportContactSchema(64, t),
    customer_support_wechat: customerSupportContactSchema(128, t),
    customer_support_telegram: customerSupportContactSchema(256, t),
    Logo: z.string().optional(),
    CompactLogo: z.string().optional(),
    Favicon: z.string().url().optional().or(z.literal('')),
    Footer: z.string().optional(),
    About: z.string().optional(),
    HomePageContent: z.string().optional(),
    general_setting: z.object({
      docs_link: z.string(),
    }),
    legal: z.object({
      user_agreement: z.string().optional(),
      privacy_policy: z.string().optional(),
    }),
  })

  const { form, handleSubmit, handleReset, isDirty, isSubmitting } =
    useSettingsForm<SystemInfoFormValues>({
      resolver: zodResolver(systemInfoSchemaWithI18n) as Resolver<
        SystemInfoFormValues,
        unknown,
        SystemInfoFormValues
      >,
      defaultValues: normalizedDefaults,
      onSubmit: async (data, changedFields) => {
        if (pendingLogo && changedFields.Logo === pendingLogo.url) {
          // Persist only the server URL. The settings hook uses data as its reset baseline.
          data.Logo = await uploadSiteLogo(pendingLogo.file)
          changedFields.Logo = data.Logo
        }
        if (
          pendingCompactLogo &&
          changedFields.CompactLogo === pendingCompactLogo.url
        ) {
          data.CompactLogo = await uploadSiteLogo(pendingCompactLogo.file)
          changedFields.CompactLogo = data.CompactLogo
        }
        for (const [key, value] of Object.entries(changedFields)) {
          let v = normalizeValue(value)
          if (key === 'ServerAddress' || key === 'TaskPublicAddress') {
            v = v.replace(/\/+$/, '')
          }
          await updateOption.mutateAsync({
            key,
            value: v,
          })
        }
        setPendingLogo(null)
        setPendingCompactLogo(null)
      },
    })

  return (
    <>
      <FormNavigationGuard when={isDirty} />

      <SettingsSection title={t('System Information')}>
        <Form {...form}>
          <SettingsForm onSubmit={handleSubmit}>
            <SettingsPageFormActions
              onSave={handleSubmit}
              onReset={() => {
                handleReset()
                setPendingLogo(null)
                setPendingCompactLogo(null)
              }}
              isSaving={isSubmitting || updateOption.isPending}
              isResetDisabled={!isDirty}
            />
            <FormDirtyIndicator isDirty={isDirty} />
            <SettingsFormGrid>
              <FormField
                control={form.control}
                name='SystemName'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('System Name')}</FormLabel>
                    <FormControl>
                      <Input placeholder={t('New API')} {...field} />
                    </FormControl>
                    <FormDescription>
                      {t(
                        'Website name used in browser titles on both the site and admin console'
                      )}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name='CompactLogo'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Collapsed Sidebar Icon')}</FormLabel>
                    <div className='flex min-w-0 items-center gap-2'>
                      {field.value && (
                        <img
                          src={field.value}
                          alt=''
                          className='h-9 w-9 shrink-0 rounded border object-contain p-1'
                        />
                      )}
                      <FormControl>
                        <Input
                          type='file'
                          className='sr-only'
                          accept='image/png,image/jpeg,image/webp'
                          name={field.name}
                          ref={(element) => {
                            field.ref(element)
                            compactLogoInputRef.current = element
                          }}
                          onBlur={field.onBlur}
                          disabled={isSubmitting}
                          aria-label={t('Collapsed Sidebar Icon')}
                          onChange={(event) => {
                            const file = event.target.files?.[0]
                            event.target.value = ''
                            if (!file) return
                            if (
                              file.size === 0 ||
                              file.size > 2 * 1024 * 1024 ||
                              (file.type &&
                                ![
                                  'image/png',
                                  'image/jpeg',
                                  'image/webp',
                                ].includes(file.type))
                            ) {
                              form.setError('CompactLogo', {
                                message: t(
                                  'Use a PNG, JPEG or WebP logo up to 2 MB and 2048 × 2048 pixels.'
                                ),
                              })
                              return
                            }
                            form.clearErrors('CompactLogo')
                            const url = URL.createObjectURL(file)
                            setPendingCompactLogo({ file, url })
                            field.onChange(url)
                          }}
                        />
                      </FormControl>
                      <Button
                        type='button'
                        variant='outline'
                        size='sm'
                        disabled={isSubmitting}
                        onClick={() => compactLogoInputRef.current?.click()}
                      >
                        {t('Upload')}
                      </Button>
                      {field.value && (
                        <Button
                          type='button'
                          variant='ghost'
                          size='sm'
                          disabled={isSubmitting}
                          onClick={() => {
                            form.clearErrors('CompactLogo')
                            setPendingCompactLogo(null)
                            field.onChange('')
                          }}
                        >
                          {t('Remove')}
                        </Button>
                      )}
                    </div>
                    <FormDescription>
                      {t(
                        'Only affects the authenticated console sidebar when collapsed; it does not change the home, login, or registration page logo. When empty, the regular site logo is used. Use a PNG, JPEG or WebP image up to 2 MB and 2048 × 2048 pixels.'
                      )}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name='ServerAddress'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Server Address')}</FormLabel>
                    <FormControl>
                      <Input placeholder='https://yourdomain.com' {...field} />
                    </FormControl>
                    <FormDescription>
                      {t(
                        'The public URL of your server, used for OAuth callbacks, webhooks, and other external integrations'
                      )}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name='TaskPublicAddress'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Async Task Public Address')}</FormLabel>
                    <FormControl>
                      <Input
                        placeholder='https://media.example.com/tasks'
                        {...field}
                      />
                    </FormControl>
                    <FormDescription>
                      {t(
                        'Public base URL for async task media. Supports a dedicated media domain, port, or Nginx path prefix; falls back to Server Address when empty.'
                      )}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name='Logo'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Logo')}</FormLabel>
                    <div className='flex min-w-0 items-center gap-2'>
                      {field.value && (
                        <img
                          src={field.value}
                          alt=''
                          className='h-9 w-14 shrink-0 rounded border object-contain p-1'
                        />
                      )}
                      <FormControl>
                        <Input
                          type='file'
                          className='sr-only'
                          accept='image/png,image/jpeg,image/webp'
                          name={field.name}
                          ref={(element) => {
                            field.ref(element)
                            logoInputRef.current = element
                          }}
                          onBlur={field.onBlur}
                          disabled={isSubmitting}
                          aria-label={t('Logo')}
                          onChange={(event) => {
                            const file = event.target.files?.[0]
                            event.target.value = ''
                            if (!file) return
                            if (
                              file.size === 0 ||
                              file.size > 2 * 1024 * 1024 ||
                              (file.type &&
                                ![
                                  'image/png',
                                  'image/jpeg',
                                  'image/webp',
                                ].includes(file.type))
                            ) {
                              form.setError('Logo', {
                                message: t(
                                  'Use a PNG, JPEG or WebP logo up to 2 MB and 2048 × 2048 pixels.'
                                ),
                              })
                              return
                            }
                            form.clearErrors('Logo')
                            const url = URL.createObjectURL(file)
                            setPendingLogo({ file, url })
                            field.onChange(url)
                          }}
                        />
                      </FormControl>
                      <Button
                        type='button'
                        variant='outline'
                        size='sm'
                        disabled={isSubmitting}
                        onClick={() => logoInputRef.current?.click()}
                      >
                        {t('Upload')}
                      </Button>
                      {field.value && (
                        <Button
                          type='button'
                          variant='ghost'
                          size='sm'
                          disabled={isSubmitting}
                          onClick={() => {
                            form.clearErrors('Logo')
                            setPendingLogo(null)
                            field.onChange('')
                          }}
                        >
                          {t('Remove')}
                        </Button>
                      )}
                    </div>
                    <FormDescription>
                      {t(
                        'Use a PNG, JPEG or WebP logo up to 2 MB and 2048 × 2048 pixels.'
                      )}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name='Favicon'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Favicon URL')}</FormLabel>
                    <FormControl>
                      <Input
                        placeholder='https://example.com/favicon.ico'
                        {...field}
                      />
                    </FormControl>
                    <FormDescription>
                      {t(
                        'Browser tab icon for both the site and admin console, independent of the logo. Leave empty to use the default icon.'
                      )}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name='general_setting.docs_link'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Documentation Link')}</FormLabel>
                    <FormControl>
                      <Input
                        placeholder={t('https://docs.example.com')}
                        {...field}
                      />
                    </FormControl>
                    <FormDescription>
                      {t('Link to your documentation site')}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <SettingsFormGridItem span='full'>
                <div className='space-y-1'>
                  <h3 className='text-base font-semibold'>
                    {t('Customer Support')}
                  </h3>
                  <p className='text-muted-foreground text-sm'>
                    {t(
                      'Configure only the channels you support. Non-empty contacts are shown to users.'
                    )}
                  </p>
                </div>
              </SettingsFormGridItem>

              <FormField
                control={form.control}
                name='customer_support_qq'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('QQ')}</FormLabel>
                    <FormControl>
                      <Input
                        maxLength={64}
                        placeholder={t('QQ number or support account')}
                        {...field}
                      />
                    </FormControl>
                    <FormDescription>
                      {t('Leave blank to hide this contact from users.')}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name='customer_support_wechat'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('WeChat')}</FormLabel>
                    <FormControl>
                      <Input
                        maxLength={128}
                        placeholder={t('WeChat ID or phone number')}
                        {...field}
                      />
                    </FormControl>
                    <FormDescription>
                      {t('Leave blank to hide this contact from users.')}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name='customer_support_telegram'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Telegram')}</FormLabel>
                    <FormControl>
                      <Input
                        maxLength={256}
                        placeholder={t('@username or https://t.me/username')}
                        {...field}
                      />
                    </FormControl>
                    <FormDescription>
                      {t('Leave blank to hide this contact from users.')}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name='Footer'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Footer')}</FormLabel>
                    <FormControl>
                      <Textarea
                        placeholder={t(
                          '© 2025 Your Company. All rights reserved.'
                        )}
                        rows={4}
                        {...field}
                      />
                    </FormControl>
                    <FormDescription>
                      {t('Footer text displayed at the bottom of pages')}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name='About'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('About')}</FormLabel>
                    <FormControl>
                      <Textarea
                        placeholder={t(
                          'Enter HTML code (e.g., <p>About us...</p>) or a URL (e.g., https://example.com) to embed as iframe'
                        )}
                        rows={4}
                        {...field}
                      />
                    </FormControl>
                    <FormDescription>
                      {t(
                        'Supports HTML markup or iframe embedding. Enter HTML code directly, or provide a complete URL to automatically embed it as an iframe.'
                      )}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <SettingsFormGridItem span='full'>
                <FormField
                  control={form.control}
                  name='HomePageContent'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Home Page Content')}</FormLabel>
                      <FormControl>
                        <Textarea
                          placeholder={t('Welcome to our New API...')}
                          rows={6}
                          {...field}
                        />
                      </FormControl>
                      <FormDescription>
                        {t(
                          'Content displayed on the home page (supports Markdown)'
                        )}
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </SettingsFormGridItem>

              <FormField
                control={form.control}
                name='legal.user_agreement'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('User Agreement')}</FormLabel>
                    <FormControl>
                      <Textarea
                        placeholder={t(
                          'Provide Markdown, HTML, or an external URL for the user agreement'
                        )}
                        rows={6}
                        {...field}
                      />
                    </FormControl>
                    <FormDescription>
                      {t(
                        'Leave empty to disable the agreement requirement. Supports Markdown, HTML, or a full URL to redirect users.'
                      )}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name='legal.privacy_policy'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Privacy Policy')}</FormLabel>
                    <FormControl>
                      <Textarea
                        placeholder={t(
                          'Provide Markdown, HTML, or an external URL for the privacy policy'
                        )}
                        rows={6}
                        {...field}
                      />
                    </FormControl>
                    <FormDescription>
                      {t(
                        'Leave empty to disable the privacy policy requirement. Supports Markdown, HTML, or a full URL to redirect users.'
                      )}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </SettingsFormGrid>
          </SettingsForm>
        </Form>
      </SettingsSection>
    </>
  )
}
