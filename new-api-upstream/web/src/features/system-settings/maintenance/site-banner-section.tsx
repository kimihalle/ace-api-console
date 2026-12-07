/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

For commercial licensing, please contact support@quantumnous.com
*/
import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useMemo } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import * as z from 'zod'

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
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

import { SettingsForm } from '../components/settings-form-layout'
import { SettingsPageFormActions } from '../components/settings-page-context'
import { SettingsSection } from '../components/settings-section'
import { useUpdateOption } from '../hooks/use-update-option'
import './site-banner-section.css'

const siteBannerSchema = z.object({
  enabled: z.boolean(),
  text: z.string().max(140, 'Up to 140 characters.'),
  actionLabel: z.string().max(32, 'Up to 32 characters.'),
  url: z.string().max(2048, 'Up to 2048 characters.').refine(isSafeBannerURL, 'Use a site path or an HTTP(S) URL.'),
  theme: z.enum(['amber', 'coral', 'ink']),
}).superRefine((values, context) => {
  if (values.enabled && !values.text.trim()) {
    context.addIssue({ code: 'custom', path: ['text'], message: 'Enter the banner text.' })
  }
  if ((values.actionLabel.trim() === '') !== (values.url.trim() === '')) {
    context.addIssue({ code: 'custom', path: ['url'], message: 'Enter both an action label and URL, or leave both empty.' })
  }
})

type SiteBannerValues = z.infer<typeof siteBannerSchema>

type SiteBannerSectionProps = {
  defaultValue: string
}

const defaultSiteBanner: SiteBannerValues = {
  enabled: false,
  text: '',
  actionLabel: '',
  url: '',
  theme: 'amber',
}

function isSafeBannerURL(value: string) {
  const url = value.trim()
  if (!url) return true
  if (/\\|[\u0000-\u001f]/.test(url)) return false
  if (url.startsWith('/')) return !url.startsWith('//')
  try {
    const parsed = new URL(url)
    return ['http:', 'https:'].includes(parsed.protocol) && !parsed.username && !parsed.password
  } catch {
    return false
  }
}

function parseSiteBanner(value: string): SiteBannerValues {
  try {
    const parsed = JSON.parse(value) as Partial<SiteBannerValues>
    return {
      enabled: Boolean(parsed.enabled),
      text: typeof parsed.text === 'string' ? parsed.text : '',
      actionLabel: typeof parsed.actionLabel === 'string' ? parsed.actionLabel : '',
      url: typeof parsed.url === 'string' ? parsed.url : '',
      theme: parsed.theme === 'coral' || parsed.theme === 'ink' ? parsed.theme : 'amber',
    }
  } catch {
    return defaultSiteBanner
  }
}

function serializeSiteBanner(values: SiteBannerValues) {
  return JSON.stringify({
    enabled: values.enabled,
    text: values.text.trim(),
    actionLabel: values.actionLabel.trim(),
    url: values.url.trim(),
    theme: values.theme,
  })
}

export function SiteBannerSection(props: SiteBannerSectionProps) {
  const { t } = useTranslation()
  const updateOption = useUpdateOption()
  const savedValues = useMemo(() => parseSiteBanner(props.defaultValue), [props.defaultValue])
  const form = useForm<SiteBannerValues>({
    resolver: zodResolver(siteBannerSchema),
    defaultValues: savedValues,
  })

  useEffect(() => {
    form.reset(savedValues)
  }, [savedValues, form])

  const onSubmit = async (values: SiteBannerValues) => {
    await updateOption.mutateAsync({
      key: 'SiteBanner',
      value: serializeSiteBanner(values),
    })
  }

  const text = form.watch('text')
  const actionLabel = form.watch('actionLabel')
  const theme = form.watch('theme')
  const themes = [
    { value: 'amber', label: t('Warm amber') },
    { value: 'coral', label: t('Soft coral') },
    { value: 'ink', label: t('Dark ink') },
  ]

  return (
    <SettingsSection title={t('Promotional banner')} className='site-banner-settings-section'>
      <Form {...form}>
        <SettingsForm onSubmit={form.handleSubmit(onSubmit)}>
          <SettingsPageFormActions
            onSave={form.handleSubmit(onSubmit)}
            isSaving={updateOption.isPending}
            saveLabel='Save banner'
          />
          <FormField
            control={form.control}
            name='enabled'
            render={({ field }) => (
              <FormItem className='flex flex-row items-center justify-between gap-4 rounded-lg border px-4 py-3'>
                <div>
                  <FormLabel>{t('Show banner')}</FormLabel>
                  <FormDescription>{t('Display a short strip above site navigation.')}</FormDescription>
                </div>
                <FormControl>
                  <Switch checked={field.value} onCheckedChange={field.onChange} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <div className='grid gap-4 md:grid-cols-2'>
            <FormField
              control={form.control}
              name='text'
              render={({ field }) => (
                <FormItem className='md:col-span-2'>
                  <FormLabel>{t('Banner text')}</FormLabel>
                  <FormControl>
                    <Textarea rows={2} maxLength={140} placeholder={t('New model available · View pricing')} {...field} />
                  </FormControl>
                  <FormDescription>{t('Up to 140 characters.')}</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name='actionLabel'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Action label')}</FormLabel>
                  <FormControl><Input maxLength={32} placeholder={t('View pricing')} {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name='url'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Action URL')}</FormLabel>
                  <FormControl><Input maxLength={2048} placeholder='/console/models' {...field} /></FormControl>
                  <FormDescription>{t('Use a site path or an HTTP(S) URL.')}</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name='theme'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Banner style')}</FormLabel>
                  <Select items={themes} onValueChange={field.onChange} value={field.value}>
                    <FormControl>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {themes.map(({ value, label }) => (
                        <SelectItem key={value} value={value}>{label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
          <div>
            <FormLabel>{t('Preview')}</FormLabel>
            <div className={`site-banner-preview site-banner-preview-${theme}`}>
              <span>{text.trim() || t('Banner text')}</span>
              {actionLabel.trim() && <span className='site-banner-preview-action'>{actionLabel}</span>}
            </div>
          </div>
        </SettingsForm>
      </Form>
    </SettingsSection>
  )
}
