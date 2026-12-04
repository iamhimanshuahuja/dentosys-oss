/* Expenses with a Vendors tab (bills, dues and group payments). */
import { useSearchParams } from 'react-router-dom'
import { EntityPage } from '@/components/crud/EntityPage'
import { Tabs } from '@/components/ui/overlay'
import { expensesEntity } from '@/config/entities'
import { Vendors } from './Vendors'

export default function ExpensesPage() {
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') ?? 'all') as 'all' | 'vendors'
  const tabs = <Tabs id="exp" size="sm" value={tab} onChange={(v) => setParams({ tab: v })} items={[{ value: 'all', label: 'Expenses' }, { value: 'vendors', label: 'Vendors & dues' }]} />
  if (tab === 'vendors') return <div><div className="mb-1 text-2xl font-medium tracking-tight">Expenses</div><div className="mb-4">{tabs}</div><Vendors /></div>
  return <EntityPage def={expensesEntity} headerExtra={tabs} />
}
