"use client"

import { useEffect, useState } from "react"
import { setupPushNotifications } from "@/lib/push"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { useApi } from "@/hooks/useApi"

export default function PushNotificationSetup() {
    const { api: getAuthenticatedApi } = useApi()
    const [permission, setPermission] = useState<NotificationPermission>("default")
    const [loading, setLoading] = useState(false)
    const [success, setSuccess] = useState(false)
    const [error, setError] = useState<string | null>(null)

    useEffect(() => {
        if (typeof window !== "undefined" && "Notification" in window) {
            setPermission(Notification.permission)
        }
    }, [])

    const runSetup = async () => {
        setLoading(true)
        setSuccess(false)
        setError(null)

        const authenticatedApi = await getAuthenticatedApi()
        const result = await setupPushNotifications(authenticatedApi)

        setLoading(false)

        if (result.success) {
            setSuccess(true)
            setPermission("granted")
        } else {
            setError(result.error ?? "Unknown error")
        }
    }

    const handleEnable = async () => {
        if (!("serviceWorker" in navigator) || !("Notification" in window)) {
            setError("Push notifications are not supported by this browser.")
            return
        }
        await runSetup()
    }

    const handleReset = async () => {
        if (!("serviceWorker" in navigator)) return
        setLoading(true)
        setError(null)
        setSuccess(false)
        try {
            const reg = await navigator.serviceWorker.ready
            const existing = await reg.pushManager.getSubscription()
            if (existing) await existing.unsubscribe()
        } catch {
            // ignore
        }
        await runSetup()
    }

    const renderStatus = () => {
        if (success) return <Badge className="bg-emerald-600">Enabled</Badge>
        if (permission === "granted") return <Badge variant="secondary">Granted</Badge>
        if (permission === "denied") return <Badge variant="destructive">Blocked</Badge>
        return <Badge variant="secondary">Not enabled</Badge>
    }

    return (
        <Card>
            <CardHeader>
                <div className="flex items-center justify-between gap-2">
                    <CardTitle className="text-base">Push Notifications</CardTitle>
                    {renderStatus()}
                </div>
                <CardDescription>
                    Receive morning task & reading digest reminders on this device.
                </CardDescription>
            </CardHeader>

            <CardContent className="space-y-4">
                {permission === "denied" && (
                    <p className="text-sm text-red-600">
                        Notifications are blocked in your browser settings. Enable them to receive digests.
                    </p>
                )}

                {error && <p className="text-sm text-red-600">{error}</p>}

                {success && (
                    <p className="text-sm text-emerald-700">
                        Subscription saved — this device will receive notifications.
                    </p>
                )}

                <div className="flex flex-wrap gap-2">
                    <Button size="sm" onClick={handleEnable} disabled={loading}>
                        {loading ? "Working..." : "Enable notifications"}
                    </Button>
                    {permission === "granted" && !success && (
                        <Button size="sm" variant="outline" onClick={handleReset} disabled={loading}>
                            Reset & Re-sync
                        </Button>
                    )}
                </div>
            </CardContent>
        </Card>
    )
}
