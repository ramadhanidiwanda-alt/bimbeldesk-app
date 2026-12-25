# 0007 — Grades and report cards for school teachers

Status: accepted, 25 December 2026, by the owner.

## Problem

Teachers build a new Excel model every term: daily grades, daily tests, homework, mid-term, final and
school exams, plus conduct. They retype the same numbers and rebuild the formulas. It is the strongest
pain point in our own market research.

## Decision

**A grade is a fact, typed once. Everything else is derived** (decision 0003): averages, weights,
final grade, predicate, completeness.

- **A class roster is not the student list.** `murid` needs a guardian with a WhatsApp number and counts
  against the plan's student cap. A school class of 32 has neither numbers nor a place in that cap. So a
  gradebook has its own roster, with an optional link to a `murid`.
- **An empty grade is never a zero.** It leaves the result marked incomplete, and weights are not
  silently redistributed.
- **The scheme is data.** Components, weights and whether a component counts towards the report are set
  per subject, starting from a template. Schools differ, and the curriculum guidance lets them choose.
- **Conduct is separate** from academic grades: a predicate and a description.
- **Remedial keeps both numbers.** The original grade stays visible.
- **A published report card is frozen.** Later changes make a new revision; the old one is kept.
- **A published report card belongs to the child it was published for.** The link to a `murid` is frozen
  with the revision; linking the row to another child changes nothing on a parent page until the report
  is published again.
- **It can be taken back.** Withdrawing is a fact of its own (`rapor_ditarik`): the card leaves the
  parent page, the class print and the API, and stays on file. Removing a student from the class
  withdraws too, because the class page no longer reaches them. Only publishing that student again
  by name brings it back; publishing the whole class skips it.
- **A tutor fills in, the owner and admins decide.** In an assigned class a tutor enters grades, conduct
  and descriptions. Roster, subjects, components, assessments, publishing and withdrawing are for the
  owner and admins. A school teacher is the owner of the institution they signed up with.
- **AI may write the description, never a number.** Its output is checked against the facts.
- Tryout results can be taken in without retyping.

It lives in the same app; a sign-up mode for school teachers leads straight to it. Free: one class.
Paid plans: unlimited. Limits apply only with billing on, like every other plan rule.

## Not done

Import into the government's e-Rapor. Its file format has not been verified; do not promise it.
