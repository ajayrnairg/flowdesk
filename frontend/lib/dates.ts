/**
 * Timezone-safe YYYY-MM-DD helpers.
 * Avoids the classic JS bug where `date.toISOString().split("T")[0]` shifts
 * midnight local time (e.g. IST UTC+5:30) back to the previous day in UTC.
 */

export function formatLocalDate(date: Date): string {
    const y = date.getFullYear()
    const m = String(date.getMonth() + 1).padStart(2, "0")
    const d = String(date.getDate()).padStart(2, "0")
    return `${y}-${m}-${d}`
}

export function parseLocalDate(ymd: string | null | undefined): Date | undefined {
    if (!ymd) return undefined
    const parts = ymd.split("-")
    if (parts.length !== 3) {
        const parsed = new Date(ymd)
        return Number.isNaN(parsed.getTime()) ? undefined : parsed
    }
    const y = Number(parts[0])
    const m = Number(parts[1])
    const d = Number(parts[2])
    if (!y || !m || !d) return undefined
    return new Date(y, m - 1, d)
}

export function addDays(date: Date, days: number): Date {
    const next = new Date(date.getFullYear(), date.getMonth(), date.getDate())
    next.setDate(next.getDate() + days)
    return next
}

export function todayLocalYmd(): string {
    return formatLocalDate(new Date())
}

export function diffDaysFromToday(ymd: string, todayYmd?: string): number {
    const target = parseLocalDate(ymd)
    const today = parseLocalDate(todayYmd || todayLocalYmd()) || new Date()
    if (!target) return 0
    const msPerDay = 24 * 60 * 60 * 1000
    const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()
    const t1 = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime()
    return Math.round((t1 - t0) / msPerDay)
}

export function formatRelativeDate(ymd: string | null | undefined, todayYmd?: string): string {
    if (!ymd) return "No date"
    const diff = diffDaysFromToday(ymd, todayYmd)
    if (diff === 0) return "Today"
    if (diff === 1) return "Tomorrow"
    if (diff === -1) return "Yesterday"
    if (diff < -1 && diff >= -14) return `${Math.abs(diff)}d ago`
    if (diff > 1 && diff <= 7) return `In ${diff}d`

    const d = parseLocalDate(ymd)
    if (!d) return ymd
    const nowYear = new Date().getFullYear()
    return d.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        ...(d.getFullYear() !== nowYear ? { year: "numeric" } : {}),
    })
}

export function formatDisplayHeadingDate(todayYmd?: string): string {
    const d = parseLocalDate(todayYmd) || new Date()
    return d.toLocaleDateString("en-US", {
        weekday: "long",
        month: "short",
        day: "numeric",
    })
}

export function isBeforeToday(ymd: string | null | undefined, todayYmd?: string): boolean {
    if (!ymd) return false
    return diffDaysFromToday(ymd, todayYmd) < 0
}
