"use client"

import { useEffect } from "react"
import { useRouter, usePathname } from "next/navigation"
import Link from "next/link"
import type { ReactNode } from "react"
import { CheckSquare, BookOpen, Search, Settings } from "lucide-react"

import { Toaster } from "@/components/ui/sonner"
import { registerServiceWorker } from "@/lib/push"
import DashboardNav from "@/components/DashboardNav"

const navItems = [
    { name: "Planner", href: "/planner", icon: CheckSquare },
    { name: "Library", href: "/library", icon: BookOpen },
    { name: "Search", href: "/search", icon: Search },
    { name: "Settings", href: "/settings", icon: Settings },
]

function MobileBottomNav() {
    const pathname = usePathname()

    return (
        <nav className="md:hidden fixed bottom-0 w-full bg-background/95 backdrop-blur border-t border-border flex justify-around items-center h-16 z-50 px-2 pb-safe">
            {navItems.map((item) => {
                const isActive =
                    pathname.startsWith(item.href) ||
                    (item.href === "/library" && pathname.startsWith("/knowledge"))
                const Icon = item.icon
                return (
                    <Link
                        key={item.name}
                        href={item.href}
                        className={`flex flex-col items-center justify-center w-full h-full gap-1 transition-colors ${
                            isActive ? "text-primary" : "text-muted-foreground hover:text-foreground"
                        }`}
                    >
                        <Icon className="w-5 h-5" />
                        <span className="text-[11px] font-medium">{item.name}</span>
                    </Link>
                )
            })}
        </nav>
    )
}

export default function DashboardLayout({
    children,
}: {
    children: ReactNode
}) {
    const router = useRouter()

    useEffect(() => {
        registerServiceWorker()
    }, [])

    useEffect(() => {
        const handler = (e: KeyboardEvent) => {
            if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                router.push("/search")
            }
        }
        window.addEventListener("keydown", handler)
        return () => window.removeEventListener("keydown", handler)
    }, [router])

    return (
        <div className="min-h-screen flex flex-col">
            <DashboardNav />

            <main className="flex-1 pb-20 md:pb-8">
                {children}
            </main>

            <MobileBottomNav />

            <Toaster richColors position="bottom-right" />
        </div>
    )
}
