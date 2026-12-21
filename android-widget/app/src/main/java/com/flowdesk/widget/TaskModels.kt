package com.flowdesk.widget

import org.json.JSONArray
import org.json.JSONObject

data class WidgetTask(
    val id: String,
    val title: String,
    val notes: String?,
    val priority: String,
    val scope: String,
    val isDone: Boolean,
    val startDate: String?,
    val dueDate: String?,
    val isOverdue: Boolean,
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("id", id)
        put("title", title)
        put("notes", notes ?: JSONObject.NULL)
        put("priority", priority)
        put("scope", scope)
        put("is_done", isDone)
        put("start_date", startDate ?: JSONObject.NULL)
        put("due_date", dueDate ?: JSONObject.NULL)
        put("is_overdue", isOverdue)
    }

    companion object {
        fun fromJson(obj: JSONObject): WidgetTask = WidgetTask(
            id = obj.optString("id"),
            title = obj.optString("title", "Untitled"),
            notes = obj.optString("notes").takeIf { it.isNotBlank() && it != "null" },
            priority = obj.optString("priority", "MEDIUM"),
            scope = obj.optString("scope", "DAILY"),
            isDone = obj.optBoolean("is_done", false),
            startDate = obj.optString("start_date").takeIf { it.isNotBlank() && it != "null" },
            dueDate = obj.optString("due_date").takeIf { it.isNotBlank() && it != "null" },
            isOverdue = obj.optBoolean("is_overdue", false),
        )
    }
}

data class WidgetCounts(
    val daily: Int = 0,
    val weekly: Int = 0,
    val monthly: Int = 0,
    val overdue: Int = 0,
)

data class WidgetFeed(
    val date: String,
    val scope: String,
    val doneCount: Int,
    val totalCount: Int,
    val overdueCount: Int,
    val counts: WidgetCounts,
    val tasks: List<WidgetTask>,
) {
    companion object {
        fun fromJson(raw: String): WidgetFeed {
            val obj = JSONObject(raw)
            val countsObj = obj.optJSONObject("counts")
            val counts = WidgetCounts(
                daily = countsObj?.optInt("daily", 0) ?: 0,
                weekly = countsObj?.optInt("weekly", 0) ?: 0,
                monthly = countsObj?.optInt("monthly", 0) ?: 0,
                overdue = countsObj?.optInt("overdue", obj.optInt("overdue_count", 0)) ?: 0,
            )
            val arr: JSONArray = obj.optJSONArray("tasks") ?: JSONArray()
            val list = buildList {
                for (i in 0 until arr.length()) {
                    arr.optJSONObject(i)?.let { add(WidgetTask.fromJson(it)) }
                }
            }
            return WidgetFeed(
                date = obj.optString("date", ""),
                scope = obj.optString("scope", "DAILY"),
                doneCount = obj.optInt("done_count", 0),
                totalCount = obj.optInt("total_count", list.size),
                overdueCount = obj.optInt("overdue_count", 0),
                counts = counts,
                tasks = list,
            )
        }
    }
}
