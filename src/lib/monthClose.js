// Oyni yopishdan oldingi tekshiruv ro'yxati (26-band)
import { countProblemDays } from './dayEdit'
import { hasPay } from './termsHistory'

/**
 * @param {{ results: Array<{employee, summary}>, daysByEmp: Map }} view — loadMonthView natijasi
 * @returns {{ problems: Array<{name, count}>, problemDays: number, noSalary: string[], zeroDays: string[], ok: boolean }}
 */
export function monthCloseChecklist(view) {
  const results = view?.results || []
  const problems = results
    .map((r) => ({ name: r.employee.name, count: countProblemDays(view.daysByEmp?.get(r.employee.id)) }))
    .filter((x) => x.count > 0)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
  const noSalary = results
    .filter((r) => !(Number(r.summary.base_salary) > 0) && !hasPay(r.employee))
    .map((r) => r.employee.name).sort()
  const zeroDays = results.filter((r) => !(Number(r.summary.work_days) > 0)).map((r) => r.employee.name).sort()
  const problemDays = problems.reduce((s, x) => s + x.count, 0)
  return { problems, problemDays, noSalary, zeroDays, ok: !problems.length && !noSalary.length && !zeroDays.length }
}
