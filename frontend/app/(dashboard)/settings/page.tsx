"use client"

import { useCallback, useEffect, useState } from "react"
import {
    Bell,
    Bookmark,
    Copy,
    Mail,
    RefreshCw,
    Smartphone,
    Trash2,
    Check,
    Globe,
} from "lucide-react"
import { toast } from "sonner"

import PushNotificationSetup from "@/components/notifications/PushNotificationSetup"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select"
import { useApi } from "@/hooks/useApi"
import { WidgetTokenOut } from "@/types/task"

const BOOKMARKLET_SNIPPET = `javascript:(function(){var u=window.location.href,t=document.title,h=window.location.hostname,s=window.getSelection().toString().trim(),c="article";if(h.includes("youtube.com")||h.includes("youtu.be"))c="youtube";else if(h.includes("github.com"))c="github";else if(h.includes("twitter.com")||h.includes("x.com"))c="twitter";else if(h.includes("linkedin.com"))c="linkedin";var url="https://flowdesk-sand.vercel.app/save?url="+encodeURIComponent(u)+"&title="+encodeURIComponent(t)+"&text="+encodeURIComponent(s)+"&type="+c;window.open(url,"_blank");})();`

const COMMON_TIMEZONES = [
    "Asia/Kolkata",
    "UTC",
    "America/New_York",
    "America/Los_Angeles",
    "Europe/London",
    "Europe/Berlin",
    "Asia/Singapore",
    "Australia/Sydney",
]

export default function SettingsPage() {
    const { api: getAuthenticatedApi } = useApi()

    // Preferences
    const [timezone, setTimezone] = useState("Asia/Kolkata")
    const [digestHour, setDigestHour] = useState("7")
    const [savingPrefs, setSavingPrefs] = useState(false)

    // Android Widget Token
    const [widgetData, setWidgetData] = useState<WidgetTokenOut>({ token: null, feed_url: null })
    const [widgetBusy, setWidgetBusy] = useState(false)
    const [copiedKey, setCopiedKey] = useState<string | null>(null)

    // Maintenance actions
    const [reindexingAll, setReindexingAll] = useState(false)
    const [reprocessing, setReprocessing] = useState(false)
    const [sendingDigest, setSendingDigest] = useState(false)
    const [cacheStats, setCacheStats] = useState<{
        redis_connected: boolean
        hits: number
        misses: number
        hit_rate_pct: number
        ttl_days: number
    } | null>(null)

    const loadSettings = useCallback(async () => {
        try {
            const api = await getAuthenticatedApi()
            const [meRes, widgetRes, cacheRes] = await Promise.all([
                api.get("/auth/me"),
                api.get<WidgetTokenOut>("/tasks/widget-token"),
                api.get("/search/cache-stats").catch(() => null),
            ])
            if (meRes.data?.timezone) setTimezone(meRes.data.timezone)
            if (meRes.data?.digest_hour_local !== undefined) {
                setDigestHour(String(meRes.data.digest_hour_local))
            }
            setWidgetData(widgetRes.data)
            if (cacheRes?.data) setCacheStats(cacheRes.data)
        } catch {
            // non-fatal
        }
    }, [getAuthenticatedApi])

    useEffect(() => {
        loadSettings()
    }, [loadSettings])

    const copyText = async (key: string, value: string, label: string) => {
        try {
            await navigator.clipboard.writeText(value)
            setCopiedKey(key)
            toast.success(`${label} copied`)
            setTimeout(() => setCopiedKey(null), 2000)
        } catch {
            toast.error("Copy failed — select and copy manually")
        }
    }

    const handleSavePrefs = async () => {
        setSavingPrefs(true)
        try {
            const api = await getAuthenticatedApi()
            await api.patch("/auth/preferences", {
                timezone,
                digest_hour_local: Number(digestHour),
            })
            toast.success("Preferences saved")
        } catch {
            toast.error("Failed to save preferences")
        } finally {
            setSavingPrefs(false)
        }
    }

    const handleGenerateWidgetToken = async () => {
        setWidgetBusy(true)
        try {
            const api = await getAuthenticatedApi()
            const res = await api.post<WidgetTokenOut>("/tasks/widget-token/rotate")
            setWidgetData(res.data)
            toast.success("Widget feed URL generated")
        } catch {
            toast.error("Could not generate widget token")
        } finally {
            setWidgetBusy(false)
        }
    }

    const handleRevokeWidgetToken = async () => {
        setWidgetBusy(true)
        try {
            const api = await getAuthenticatedApi()
            await api.delete("/tasks/widget-token")
            setWidgetData({ token: null, feed_url: null })
            toast.success("Widget token revoked")
        } catch {
            toast.error("Could not revoke widget token")
        } finally {
            setWidgetBusy(false)
        }
    }

    const handleReindexAll = async () => {
        setReindexingAll(true)
        try {
            const api = await getAuthenticatedApi()
            const res = await api.post("/search/reindex-all")
            toast.success(`Re-indexed ${res.data.count} items for Hybrid Search!`)
        } catch {
            toast.error("Re-indexing failed")
        } finally {
            setReindexingAll(false)
        }
    }

    const handleReprocess = async () => {
        setReprocessing(true)
        try {
            const api = await getAuthenticatedApi()
            const res = await api.post("/knowledge/reprocess")
            toast.success(res.data.message)
        } catch {
            toast.error("Reprocess failed")
        } finally {
            setReprocessing(false)
        }
    }

    const handleSendDigest = async () => {
        setSendingDigest(true)
        try {
            const api = await getAuthenticatedApi()
            const res = await api.post("/notifications/send-my-digest")
            if (res.data.status === "sent") toast.success(res.data.message)
            else toast.info(res.data.message)
        } catch {
            toast.error("Failed to send digest")
        } finally {
            setSendingDigest(false)
        }
    }

    return (
        <div className="max-w-3xl mx-auto px-4 py-6 sm:py-8 space-y-6">
            <div>
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                    Settings
                </h1>
                <p className="text-sm text-slate-500 mt-1">
                    Configure timezone, Android widgets, PWA shortcuts, notifications, and search indexing.
                </p>
            </div>

            {/* Preferences */}
            <Card>
                <CardHeader>
                    <CardTitle className="text-base flex items-center gap-2">
                        <Globe className="w-4 h-4 text-slate-500" />
                        Timezone & Morning Digest
                    </CardTitle>
                    <CardDescription>
                        Used for daily task boundaries, recurring routine streaks, and digest delivery.
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                            <Label>Timezone</Label>
                            <Select value={timezone} onValueChange={setTimezone}>
                                <SelectTrigger className="w-full">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {COMMON_TIMEZONES.map((tz) => (
                                        <SelectItem key={tz} value={tz}>
                                            {tz}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>

                        <div className="space-y-1.5">
                            <Label>Preferred Digest Hour (local)</Label>
                            <Select value={digestHour} onValueChange={setDigestHour}>
                                <SelectTrigger className="w-full">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {Array.from({ length: 24 }, (_, h) => (
                                        <SelectItem key={h} value={String(h)}>
                                            {`${String(h).padStart(2, "0")}:00`}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    </div>

                    <Button size="sm" onClick={handleSavePrefs} disabled={savingPrefs}>
                        {savingPrefs ? "Saving..." : "Save Preferences"}
                    </Button>
                </CardContent>
            </Card>

            {/* Notifications */}
            <div className="space-y-2">
                <h2 className="text-sm font-semibold text-slate-700 flex items-center gap-1.5 px-1">
                    <Bell className="w-4 h-4" /> Notifications
                </h2>
                <PushNotificationSetup />
            </div>

            {/* Android Home-Screen Widget */}
            <Card>
                <CardHeader>
                    <CardTitle className="text-base flex items-center gap-2">
                        <Smartphone className="w-4 h-4 text-indigo-600" />
                        Android Home-Screen Widget & PWA
                    </CardTitle>
                    <CardDescription>
                        Standard PWAs cannot render native OS widgets directly, so FlowDesk provides a secure, read-only JSON feed you can plug into <strong>KWGT</strong> or <strong>HTTP Shortcuts</strong> on Android in 2 minutes.
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                    {widgetData.feed_url ? (
                        <div className="space-y-2">
                            <Label>Your private read-only widget feed URL</Label>
                            <div className="flex gap-2">
                                <Input readOnly value={widgetData.feed_url} className="font-mono text-xs" />
                                <Button
                                    size="icon"
                                    variant="outline"
                                    onClick={() => copyText("widget", widgetData.feed_url!, "Widget URL")}
                                    aria-label="Copy widget feed URL"
                                >
                                    {copiedKey === "widget" ? (
                                        <Check className="w-4 h-4 text-emerald-600" />
                                    ) : (
                                        <Copy className="w-4 h-4" />
                                    )}
                                </Button>
                            </div>
                            <div className="flex flex-wrap gap-2 pt-1">
                                <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={handleGenerateWidgetToken}
                                    disabled={widgetBusy}
                                >
                                    Rotate URL
                                </Button>
                                <Button
                                    size="sm"
                                    variant="ghost"
                                    className="text-red-600 hover:bg-red-50 gap-1"
                                    onClick={handleRevokeWidgetToken}
                                    disabled={widgetBusy}
                                >
                                    <Trash2 className="w-3.5 h-3.5" /> Revoke
                                </Button>
                            </div>
                        </div>
                    ) : (
                        <Button size="sm" onClick={handleGenerateWidgetToken} disabled={widgetBusy}>
                            {widgetBusy ? "Generating..." : "Generate Android Widget Feed URL"}
                        </Button>
                    )}

                    <div className="rounded-xl bg-slate-50 border p-3.5 space-y-2 text-xs text-slate-600">
                        <p className="font-semibold text-slate-800">Quick setup on Android:</p>
                        <ol className="list-decimal list-inside space-y-1">
                            <li>
                                <strong>Install PWA:</strong> Open FlowDesk in Chrome → Menu (⋮) → <em>Add to Home screen</em>. Long-press the app icon for quick shortcuts (<em>Today</em>, <em>Add Note</em>, <em>Search</em>), and use Android&apos;s Share sheet to send any link or text straight to FlowDesk.
                            </li>
                            <li>
                                <strong>Real Widget (KWGT):</strong> Add a Text item using <code className="bg-white px-1 rounded border">$wg(&quot;YOUR_FEED_URL&quot;, json, .tasks[0].title)$</code> (also exposes <code className="bg-white px-1 rounded border">.done_count</code>, <code className="bg-white px-1 rounded border">.total_count</code>, <code className="bg-white px-1 rounded border">.overdue_count</code>).
                            </li>
                            <li>
                                <strong>Quick Action Tile (HTTP Shortcuts):</strong> Create a GET shortcut pointing to your feed URL to pop up today&apos;s checklist on tap.
                            </li>
                        </ol>
                    </div>
                </CardContent>
            </Card>

            {/* Bookmarklet */}
            <Card>
                <CardHeader>
                    <CardTitle className="text-base flex items-center gap-2">
                        <Bookmark className="w-4 h-4 text-slate-500" />
                        Browser Bookmarklet (Desktop)
                    </CardTitle>
                    <CardDescription>
                        Clip highlighted text or save any page (including X/Twitter & LinkedIn) in 1 click.
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                    <div className="flex gap-2">
                        <Input readOnly value={BOOKMARKLET_SNIPPET} className="font-mono text-xs" />
                        <Button
                            size="sm"
                            variant="outline"
                            className="shrink-0 gap-1.5"
                            onClick={() => copyText("bm", BOOKMARKLET_SNIPPET, "Bookmarklet")}
                        >
                            {copiedKey === "bm" ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                            Copy
                        </Button>
                    </div>
                    <p className="text-xs text-slate-500">
                        Create a new bookmark in Chrome/Arc/Brave, name it <strong>Save to FlowDesk</strong>, and paste this code into the URL field.
                    </p>
                </CardContent>
            </Card>

            {/* Maintenance */}
            <Card>
                <CardHeader>
                    <CardTitle className="text-base">Library & Digest Tools</CardTitle>
                    <CardDescription>
                        Maintenance actions for search indexing, failed saves, and email digests.
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                    <div className="flex flex-wrap gap-2">
                        <Button size="sm" variant="outline" onClick={handleReindexAll} disabled={reindexingAll} className="gap-1.5">
                            <RefreshCw className={`w-4 h-4 ${reindexingAll ? "animate-spin" : ""}`} />
                            {reindexingAll ? "Re-indexing..." : "Re-index All for Search"}
                        </Button>
                        <Button size="sm" variant="outline" onClick={handleReprocess} disabled={reprocessing} className="gap-1.5">
                            <RefreshCw className={`w-4 h-4 ${reprocessing ? "animate-spin" : ""}`} />
                            {reprocessing ? "Retrying..." : "Retry Failed Saves"}
                        </Button>
                        <Button size="sm" variant="outline" onClick={handleSendDigest} disabled={sendingDigest} className="gap-1.5">
                            <Mail className="w-4 h-4" />
                            {sendingDigest ? "Sending..." : "Send Test Digest"}
                        </Button>
                    </div>
                    {cacheStats && (
                        <p className="text-xs text-slate-500 border-t pt-3">
                            Search cache:{" "}
                            {cacheStats.redis_connected ? (
                                <span className="text-slate-700 font-medium">
                                    Connected · {cacheStats.ttl_days}d TTL · {cacheStats.hits} hits / {cacheStats.misses} misses ({cacheStats.hit_rate_pct}% hit rate)
                                </span>
                            ) : (
                                <span className="text-amber-600 font-medium">
                                    Offline (running uncached — restore Redis to enable)
                                </span>
                            )}
                        </p>
                    )}
                </CardContent>
            </Card>
        </div>
    )
}
