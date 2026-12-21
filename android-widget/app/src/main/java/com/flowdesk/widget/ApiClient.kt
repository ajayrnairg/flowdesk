package com.flowdesk.widget

import android.content.Context
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL

object ApiClient {
    private const val CONNECT_TIMEOUT_MS = 25_000
    private const val READ_TIMEOUT_MS = 25_000

    data class ApiResult<T>(val ok: Boolean, val data: T? = null, val error: String? = null, val code: Int = 0)

    private fun open(context: Context, path: String, method: String): HttpURLConnection {
        val url = URL("${Prefs.getBaseUrl(context)}$path")
        return (url.openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = CONNECT_TIMEOUT_MS
            readTimeout = READ_TIMEOUT_MS
            setRequestProperty("Accept", "application/json")
            setRequestProperty("X-Widget-Token", Prefs.getToken(context))
            if (method == "POST" || method == "PATCH") {
                setRequestProperty("Content-Type", "application/json; charset=UTF-8")
                doOutput = true
            }
        }
    }

    private fun readStream(conn: HttpURLConnection, isError: Boolean): String {
        val stream = (if (isError) conn.errorStream else conn.inputStream) ?: return ""
        return BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).use { it.readText() }
    }

    private fun friendlyError(code: Int, body: String): String {
        if (code == 401) return "Invalid or revoked token"
        if (code == 404) return "Task not found"
        val detail = runCatching { JSONObject(body).optString("detail") }.getOrNull()
        if (!detail.isNullOrBlank()) return detail
        return "Server error ($code)"
    }

    fun fetchFeed(context: Context, scope: String): ApiResult<WidgetFeed> {
        if (!Prefs.isConfigured(context)) return ApiResult(false, error = "Not configured")
        return try {
            val conn = open(context, "/tasks/widget-feed?scope=$scope", "GET")
            val code = conn.responseCode
            if (code in 200..299) {
                val raw = readStream(conn, false)
                val feed = WidgetFeed.fromJson(raw)
                Prefs.saveFeedJson(context, scope, raw)
                ApiResult(true, data = feed, code = code)
            } else {
                val err = friendlyError(code, readStream(conn, true))
                Prefs.setLastError(context, err)
                ApiResult(false, error = err, code = code)
            }
        } catch (e: Exception) {
            val msg = "Offline or server waking up"
            Prefs.setLastError(context, msg)
            ApiResult(false, error = msg)
        }
    }

    fun createTask(
        context: Context,
        title: String,
        notes: String?,
        scope: String,
        priority: String,
        startDate: String?,
        dueDate: String?,
    ): ApiResult<WidgetTask> {
        return try {
            val conn = open(context, "/tasks/widget-tasks", "POST")
            val payload = JSONObject().apply {
                put("title", title.trim())
                if (!notes.isNullOrBlank()) put("notes", notes.trim())
                put("scope", scope)
                put("priority", priority)
                if (!startDate.isNullOrBlank()) put("start_date", startDate)
                if (!dueDate.isNullOrBlank()) put("due_date", dueDate)
            }
            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { it.write(payload.toString()) }
            val code = conn.responseCode
            if (code in 200..299) {
                val raw = readStream(conn, false)
                ApiResult(true, data = WidgetTask.fromJson(JSONObject(raw)), code = code)
            } else {
                ApiResult(false, error = friendlyError(code, readStream(conn, true)), code = code)
            }
        } catch (e: Exception) {
            ApiResult(false, error = e.message ?: "Network error")
        }
    }

    fun updateTask(
        context: Context,
        taskId: String,
        title: String,
        notes: String?,
        scope: String,
        priority: String,
        startDate: String?,
        dueDate: String?,
    ): ApiResult<WidgetTask> {
        return try {
            val conn = open(context, "/tasks/widget-tasks/$taskId", "PATCH")
            val payload = JSONObject().apply {
                put("title", title.trim())
                put("notes", if (notes.isNullOrBlank()) JSONObject.NULL else notes.trim())
                put("scope", scope)
                put("priority", priority)
                put("start_date", if (startDate.isNullOrBlank()) JSONObject.NULL else startDate)
                put("due_date", if (dueDate.isNullOrBlank()) JSONObject.NULL else dueDate)
            }
            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { it.write(payload.toString()) }
            val code = conn.responseCode
            if (code in 200..299) {
                val raw = readStream(conn, false)
                ApiResult(true, data = WidgetTask.fromJson(JSONObject(raw)), code = code)
            } else {
                ApiResult(false, error = friendlyError(code, readStream(conn, true)), code = code)
            }
        } catch (e: Exception) {
            ApiResult(false, error = e.message ?: "Network error")
        }
    }

    fun toggleTask(context: Context, taskId: String, isDone: Boolean): ApiResult<WidgetTask> {
        return try {
            val conn = open(context, "/tasks/widget-tasks/$taskId/toggle", "PATCH")
            val payload = JSONObject().put("is_done", isDone)
            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { it.write(payload.toString()) }
            val code = conn.responseCode
            if (code in 200..299) {
                val raw = readStream(conn, false)
                ApiResult(true, data = WidgetTask.fromJson(JSONObject(raw)), code = code)
            } else {
                ApiResult(false, error = friendlyError(code, readStream(conn, true)), code = code)
            }
        } catch (e: Exception) {
            ApiResult(false, error = e.message ?: "Network error")
        }
    }

    fun deleteTask(context: Context, taskId: String): ApiResult<Unit> {
        return try {
            val conn = open(context, "/tasks/widget-tasks/$taskId", "DELETE")
            val code = conn.responseCode
            if (code in 200..299) {
                ApiResult(true, data = Unit, code = code)
            } else {
                ApiResult(false, error = friendlyError(code, readStream(conn, true)), code = code)
            }
        } catch (e: Exception) {
            ApiResult(false, error = e.message ?: "Network error")
        }
    }
}
