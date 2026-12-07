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
import { Gift } from 'lucide-react'
import { useEffect } from 'react'
import { useForm, type Resolver } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import * as z from 'zod'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'

const createAmountBonusDialogSchema = (
  t: (key: string) => string,
  existingAmounts: number[]
) =>
  z
    .object({
      amount: z.coerce
        .number()
        .int(t('Recharge amount must be a whole number'))
        .positive(t('Amount must be greater than 0')),
      bonus: z.coerce.number().positive(t('Bonus must be greater than 0')),
    })
    .superRefine((value, ctx) => {
      if (existingAmounts.includes(value.amount)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['amount'],
          message: t('A bonus is already configured for this amount'),
        })
      }
    })

type AmountBonusDialogFormValues = z.infer<
  ReturnType<typeof createAmountBonusDialogSchema>
>

export type AmountBonusData = {
  amount: number
  bonus: number
}

type AmountBonusDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSave: (data: AmountBonusData) => void
  editData?: AmountBonusData | null
  existingAmounts?: number[]
}

export function AmountBonusDialog({
  open,
  onOpenChange,
  onSave,
  editData,
  existingAmounts = [],
}: AmountBonusDialogProps) {
  const { t } = useTranslation()
  const schema = createAmountBonusDialogSchema(t, existingAmounts)
  const form = useForm<AmountBonusDialogFormValues>({
    resolver: zodResolver(schema) as Resolver<AmountBonusDialogFormValues>,
    defaultValues: { amount: 10, bonus: 1 },
  })

  useEffect(() => {
    if (open) {
      form.reset(editData ?? { amount: 10, bonus: 1 })
    }
  }, [editData, form, open])

  const handleSubmit = (values: AmountBonusDialogFormValues) => {
    onSave({ amount: values.amount, bonus: values.bonus })
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className='sm:max-w-md'>
        <DialogHeader>
          <DialogTitle className='flex items-center gap-2'>
            <Gift className='h-5 w-5 text-amber-600' />
            {t(editData ? 'Edit recharge bonus' : 'Add recharge bonus')}
          </DialogTitle>
          <DialogDescription>
            {t('Set the extra credit granted for this recharge amount.')}
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form
            onSubmit={form.handleSubmit(handleSubmit)}
            className='space-y-4'
          >
            <FormField
              control={form.control}
              name='amount'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Recharge amount')}</FormLabel>
                  <FormControl>
                    <Input
                      type='number'
                      min='1'
                      step='1'
                      placeholder='10'
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name='bonus'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Bonus amount')}</FormLabel>
                  <FormControl>
                    <Input
                      type='number'
                      min='0.01'
                      step='0.01'
                      placeholder='1'
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter>
              <Button
                type='button'
                variant='outline'
                onClick={() => onOpenChange(false)}
              >
                {t('Cancel')}
              </Button>
              <Button type='submit'>
                <Gift className='mr-2 h-4 w-4' />
                {t('Save bonus')}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
