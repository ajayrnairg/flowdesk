"use client"

import { useCallback, useEffect, useState } from "react"
import { useParams, useRouter } from "next/navigation"
import Link from "next/link"
import { LibraryCollection } from "@/lib/library"
import { KnowledgeItemOut } from "@/lib/knowledge"
import LibraryItemCard from "@/components/library/LibraryItemCard"
import ItemReaderDrawer from "@/components/knowledge/ItemReaderDrawer"
import { Skeleton } from "@/components/ui/skeleton"
import { useApi } from "@/hooks/useApi"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Button } from "@/components/ui/button"
import { toast } from "sonner"
import { ArrowLeft, Trash2 } from "lucide-react"

type TabValue = "ALL" | "UNREAD" | "READING" | "DONE"

export default function CollectionPage() {
    const { api: getAuthenticatedApi } = useApi()
    const params = useParams()
    const collectionId = params.collection_id as string
    const router = useRouter()

    const [collection, setCollection] = useState<LibraryCollection | null>(null)
    const [items, setItems] = useState<KnowledgeItemOut[]>([])
    const [loading, setLoading] = useState(true)
    const [itemsLoading, setItemsLoading] = useState(false)
    const [activeTab, setActiveTab] = useState<TabValue>("ALL")
    const [confirmDelete, setConfirmDelete] = useState(false)
    const [readerItemId, setReaderItemId] = useState<string | null>(null)

    const fetchCollection = useCallback(async () => {
        try {
            const api = await getAuthenticatedApi()
            const res = await api.get<LibraryCollection>(`/collections/${collectionId}`)
            setCollection(res.data)
        } catch {
            toast.error("Failed to fetch collection details")
        } finally {
            setLoading(false)
        }
    }, [collectionId, getAuthenticatedApi])

    const fetchItems = useCallback(async () => {
        setItemsLoading(true)
        try {
            const api = await getAuthenticatedApi()
            const statusParam = activeTab === "ALL" ? undefined : activeTab
            const res = await api.get<KnowledgeItemOut[]>(`/collections/${collectionId}/items`, {
                params: { read_status: statusParam },
            })
            setItems(res.data)
        } catch {
            toast.error("Failed to load items")
        } finally {
            setItemsLoading(false)
        }
    }, [collectionId, activeTab, getAuthenticatedApi])

    useEffect(() => {
        fetchCollection()
    }, [fetchCollection])

    useEffect(() => {
        fetchItems()
    }, [fetchItems])

    const handleDelete = async () => {
        try {
            const api = await getAuthenticatedApi()
            await api.delete(`/collections/${collectionId}`)
            toast.success("Collection deleted")
            router.push("/library")
        } catch {
            toast.error("Failed to delete collection")
        }
    }

    if (loading) {
        return (
            <div className="p-6 space-y-6 max-w-6xl mx-auto">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-8 w-64" />
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                    {Array.from({ length: 4 }).map((_, i) => (
                        <Skeleton key={i} className="h-48 w-full rounded-xl" />
                    ))}
                </div>
            </div>
        )
    }

    if (!collection) {
        return (
            <div className="p-6 text-center space-y-2">
                <h1 className="text-xl font-semibold">Collection not found</h1>
                <Link href="/library" className="text-indigo-600 hover:underline text-sm">
                    Back to Library
                </Link>
            </div>
        )
    }

    return (
        <div className="px-4 py-6 space-y-6 max-w-6xl mx-auto">
            <div className="space-y-4">
                <div className="flex justify-between items-center">
                    <Link
                        href="/library"
                        className="group flex items-center gap-2 text-sm text-slate-500 hover:text-slate-900 transition-colors"
                    >
                        <ArrowLeft className="w-4 h-4" />
                        Back to Library
                    </Link>

                    {!collection.is_default && (
                        <div className="flex items-center gap-2">
                            {!confirmDelete ? (
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => setConfirmDelete(true)}
                                    className="text-slate-500 hover:text-red-600 gap-1.5"
                                >
                                    <Trash2 className="w-4 h-4" />
                                    Delete Collection
                                </Button>
                            ) : (
                                <div className="flex items-center gap-2">
                                    <Button variant="outline" size="sm" onClick={() => setConfirmDelete(false)}>
                                        Cancel
                                    </Button>
                                    <Button variant="destructive" size="sm" onClick={handleDelete}>
                                        Confirm Delete
                                    </Button>
                                </div>
                            )}
                        </div>
                    )}
                </div>

                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                    <div className="flex items-center gap-3">
                        <div
                            className="w-2 h-11 rounded-full shrink-0"
                            style={{ background: collection.color || "#6366f1" }}
                        />
                        <div>
                            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight flex items-center gap-2">
                                {collection.emoji && <span>{collection.emoji}</span>}
                                {collection.name}
                            </h1>
                            <p className="text-slate-500 text-sm">
                                {items.length} item{items.length !== 1 ? "s" : ""} shown
                            </p>
                        </div>
                    </div>

                    <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as TabValue)}>
                        <TabsList>
                            <TabsTrigger value="ALL">All</TabsTrigger>
                            <TabsTrigger value="UNREAD">Unread</TabsTrigger>
                            <TabsTrigger value="READING">Reading</TabsTrigger>
                            <TabsTrigger value="DONE">Done</TabsTrigger>
                        </TabsList>
                    </Tabs>
                </div>
            </div>

            {itemsLoading ? (
                <div className="flex flex-wrap gap-4">
                    {Array.from({ length: 4 }).map((_, i) => (
                        <Skeleton key={i} className="h-48 w-52 rounded-xl" />
                    ))}
                </div>
            ) : items.length === 0 ? (
                <div className="py-12 text-center text-slate-500 border-2 border-dashed rounded-xl bg-white">
                    No items found for this filter.
                </div>
            ) : (
                <div className="flex flex-wrap gap-4">
                    {items.map((item) => (
                        <LibraryItemCard
                            key={item.id}
                            item={item}
                            onOpen={(id) => setReaderItemId(id)}
                            onStatusChanged={fetchItems}
                        />
                    ))}
                </div>
            )}

            <ItemReaderDrawer
                itemId={readerItemId}
                onClose={() => setReaderItemId(null)}
                onUpdated={fetchItems}
                onDeleted={(deletedId) => {
                    setItems((prev) => prev.filter((i) => i.id !== deletedId))
                }}
            />
        </div>
    )
}
