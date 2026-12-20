import { useCallback } from "react"
import { useAuth } from "@clerk/nextjs"
import api from "@/lib/api"

export function useApi() {
  const { getToken } = useAuth()

  const authenticatedApi = useCallback(async () => {
    const token = await getToken({ template: "flowdesk" })

    if (token) {
      api.defaults.headers.common["Authorization"] = `Bearer ${token}`
    } else {
      delete api.defaults.headers.common["Authorization"]
    }

    return api
  }, [getToken])

  return { api: authenticatedApi }
}
