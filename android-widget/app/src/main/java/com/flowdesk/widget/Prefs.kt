package com.flowdesk.widget

import android.content.Context
import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject

object Prefs {
    private const val FILE = "flowdesk_widget_prefs"
    private const val KEY_BASE_URL = "base_url"
    private const val KEY_TOKEN = "widget_token"
    private const val KEY_SCOPE = "active_scope"
    private const val KEY_LAST_ERROR = "last_error"
    private const val KEY_FEED_PREFIX = "feed_json_"

    const val DEFAULT_BASE_URL = "https://flowdesk-873y.onrender.com"
    const val WEB_PLANNER_URL = "https://flowdesk-sand.vercel.app/planner"

    private fun sp(context: Context) = context.getSharedPreferences(FILE, Context.MODE_PRIVATE)

    fun getBaseUrl(context: Context): String =
        (sp(context).getString(KEY_BASE_URL, DEFAULT_BASE_URL) ?: DEFAULT_BASE_URL).trimEnd('/')

    fun getToken(context: Context): String =
        (sp(context).getString(KEY_TOKEN, "") ?: "").trim()

    fun isConfigured(context: Context): Boolean = getToken(context).length >= 16

    fun getActiveScope(context: Context): String =
        sp(context).getString(KEY_SCOPE, "DAILY") ?: "DAILY"

    fun setActiveScope(context: Context, scope: String) {
        sp(context).edit().putString(KEY_SCOPE, scope).apply()
    }

    fun getLastError(context: Context): String? =
        sp(context).getString(KEY_LAST_ERROR, null)

    fun setLastError(context: Context, error: String?) {
        sp(context).edit().putString(KEY_LAST_ERROR, error).apply()
    }

    /**
     * Accepts EITHER the full feed URL copied from Settings
     * (`https://flowdesk-873y.onrender.com/tasks/widget-feed?token=...`)
     * OR a bare widget token string.
     */
    fun saveFromInput(context: Context, rawInput: String, fallbackBaseUrl: String = DEFAULT_BASE_URL): Boolean {
        val trimmed = rawInput.trim()
        if (trimmed.isEmpty()) return false

        var baseUrl = fallbackBaseUrl.trimEnd('/')
        var token = trimmed

        if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
            val uri = Uri.parse(trimmed)
            val parsedToken = uri.getQueryParameter("token")
            if (parsedToken.isNullOrBlank() || parsedToken.length < 16) return false
            val scheme = uri.scheme ?: "https"
            val host = uri.host ?: return false
            val portPart = if (uri.port != -1) ":${uri.port}" else ""
            baseUrl = "$scheme://$host$portPart"
            token = parsedToken.trim()
        } else if (token.length < 16) {
            return false
        }

        sp(context).edit()
            .putString(KEY_BASE_URL, baseUrl)
            .putString(KEY_TOKEN, token)
            .putString(KEY_LAST_ERROR, null)
            .apply()
        return true
    }

    fun clearAuth(context: Context) {
        sp(context).edit()
            .remove(KEY_TOKEN)
            .remove(KEY_LAST_ERROR)
            .remove("${KEY_FEED_PREFIX}DAILY")
            .remove("${KEY_FEED_PREFIX}WEEKLY")
            .remove("${KEY_FEED_PREFIX}MONTHLY")
            .apply()
    }

    fun saveFeedJson(context: Context, scope: String, rawJson: String) {
        sp(context).edit()
            .putString("$KEY_FEED_PREFIX$scope", rawJson)
            .putString(KEY_LAST_ERROR, null)
            .apply()
    }

    fun loadFeed(context: Context, scope: String): WidgetFeed? {
        val raw = sp(context).getString("$KEY_FEED_PREFIX$scope", null) ?: return null
        return runCatching { WidgetFeed.fromJson(raw) }.getOrNull()
    }

    /** Optimistically flips a task's completion flag in cached JSON for snappy checkbox UX. */
    fun optimisticToggle(context: Context, scope: String, taskId: String, newDone: Boolean) {
        val raw = sp(context).getString("$KEY_FEED_PREFIX$scope", null) ?: return
        runCatching {
            val obj = JSONObject(raw)
            val arr: JSONArray = obj.optJSONArray("tasks") ?: return
            var doneCount = 0
            for (i in 0 until arr.length()) {
                val item = arr.optJSONObject(i) ?: continue
                if (item.optString("id") == taskId) {
                    item.put("is_done", newDone)
                }
                if (item.optBoolean("is_done", false)) doneCount++
            }
            obj.put("done_count", doneCount)
            sp(context).edit().putString("$KEY_FEED_PREFIX$scope", obj.toString()).apply()
        }
    }
}
