"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { BookOpen, Search, CheckSquare, Settings } from "lucide-react"
import { UserButton } from "@clerk/nextjs"

const navItems = [
    {
        label: "Planner",
        href: "/planner",
        icon: CheckSquare,
    },
    {
        label: "Library",
        href: "/library",
        icon: BookOpen,
    },
    {
        label: "Search",
        href: "/search",
        icon: Search,
        hasShortcut: true,
    },
    {
        label: "Settings",
        href: "/settings",
        icon: Settings,
    },
]

export default function DashboardNav() {
    const pathname = usePathname()
    const [isMac, setIsMac] = useState(false)

    useEffect(() => {
        setIsMac(navigator.platform.toUpperCase().indexOf("MAC") >= 0)
    }, [])

    return (
        <nav className="sticky top-0 z-40 w-full border-b bg-background/90 backdrop-blur supports-[backdrop-filter]:bg-background/70">
            <div className="max-w-5xl mx-auto px-4 h-14 flex items-center justify-between gap-2">
                <div className="flex items-center">
                    <Link href="/planner" className="font-bold text-lg tracking-tight select-none mr-8">
                        FlowDesk
                    </Link>

                    <div className="hidden md:flex items-center gap-1">
                        {navItems.map(({ label, href, icon: Icon, hasShortcut }) => {
                            const active =
                                pathname.startsWith(href) ||
                                (href === "/library" && pathname.startsWith("/knowledge"))
                            const onSearch = pathname.startsWith("/search")
                            return (
                                <Link
                                    key={href}
                                    href={href}
                                    className={[
                                        "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium transition-colors",
                                        active
                                            ? "bg-primary text-primary-foreground"
                                            : "text-muted-foreground hover:text-foreground hover:bg-accent",
                                    ].join(" ")}
                                >
                                    <Icon className="w-4 h-4 shrink-0" />
                                    <span>{label}</span>
                                    {hasShortcut && !onSearch && (
                                        <span className="ml-1.5 hidden lg:inline-flex items-center gap-0.5 text-[10px] font-medium bg-muted border border-border rounded px-1 py-0.5 text-muted-foreground leading-none opacity-80">
                                            <span>{isMac ? "⌘" : "Ctrl"}</span>
                                            <span>K</span>
                                        </span>
                                    )}
                                </Link>
                            )
                        })}
                    </div>
                </div>

                <div className="flex items-center">
                    <UserButton />
                </div>
            </div>
        </nav>
    )
}
