package com.flowdesk.widget

import android.content.Context
import android.content.Intent
import android.graphics.Paint
import android.view.View
import android.widget.RemoteViews
import android.widget.RemoteViewsService

class TasksWidgetService : RemoteViewsService() {
    override fun onGetViewFactory(intent: Intent): RemoteViewsFactory =
        TasksRemoteViewsFactory(applicationContext)
}

private class TasksRemoteViewsFactory(
    private val context: Context,
) : RemoteViewsService.RemoteViewsFactory {

    private var tasks: List<WidgetTask> = emptyList()

    override fun onCreate() {
        loadFromPrefs()
    }

    override fun onDataSetChanged() {
        loadFromPrefs()
    }

    private fun loadFromPrefs() {
        val scope = Prefs.getActiveScope(context)
        tasks = Prefs.loadFeed(context, scope)?.tasks ?: emptyList()
    }

    override fun onDestroy() {
        tasks = emptyList()
    }

    override fun getCount(): Int = tasks.size

    override fun getViewAt(position: Int): RemoteViews {
        val rv = RemoteViews(context.packageName, R.layout.widget_task_item)
        if (position !in tasks.indices) return rv

        val task = tasks[position]
        rv.setTextViewText(R.id.item_title, task.title)

        // Priority strip color
        val stripRes = when (task.priority) {
            "HIGH" -> R.drawable.bg_priority_high
            "LOW" -> R.drawable.bg_priority_low
            else -> R.drawable.bg_priority_medium
        }
        rv.setInt(R.id.item_priority_strip, "setBackgroundResource", stripRes)

        // Checkbox state + title styling
        if (task.isDone) {
            rv.setImageViewResource(R.id.item_checkbox, R.drawable.ic_checkbox_checked)
            rv.setInt(
                R.id.item_title,
                "setPaintFlags",
                Paint.STRIKE_THRU_TEXT_FLAG or Paint.ANTI_ALIAS_FLAG,
            )
            rv.setTextColor(R.id.item_title, 0xFF94A3B8.toInt())
        } else {
            rv.setImageViewResource(R.id.item_checkbox, R.drawable.ic_checkbox_unchecked)
            rv.setInt(R.id.item_title, "setPaintFlags", Paint.ANTI_ALIAS_FLAG)
            rv.setTextColor(R.id.item_title, 0xFF0F172A.toInt())
        }

        // Subtitle (due / start / overdue)
        val meta = buildString {
            if (task.isOverdue && !task.isDone) append("OVERDUE")
            if (!task.dueDate.isNullOrBlank()) {
                if (isNotEmpty()) append(" · ")
                append("Due ${task.dueDate}")
            } else if (!task.startDate.isNullOrBlank() && task.scope != "DAILY") {
                append("Start ${task.startDate}")
            }
        }
        if (meta.isNotEmpty()) {
            rv.setViewVisibility(R.id.item_meta, View.VISIBLE)
            rv.setTextViewText(R.id.item_meta, meta)
            rv.setTextColor(
                R.id.item_meta,
                if (task.isOverdue && !task.isDone) 0xFFDC2626.toInt() else 0xFF64748B.toInt(),
            )
        } else {
            rv.setViewVisibility(R.id.item_meta, View.GONE)
        }

        // Click 1: Checkbox toggles completion right on the home screen
        val toggleFill = Intent().apply {
            putExtra(FlowDeskWidgetProvider.EXTRA_CLICK_TYPE, FlowDeskWidgetProvider.CLICK_TOGGLE)
            putExtra(FlowDeskWidgetProvider.EXTRA_TASK_ID, task.id)
            putExtra(FlowDeskWidgetProvider.EXTRA_NEW_DONE, !task.isDone)
        }
        rv.setOnClickFillInIntent(R.id.item_checkbox, toggleFill)

        // Click 2: Row text opens QuickTaskActivity to edit/move/delete
        val editFill = Intent().apply {
            putExtra(FlowDeskWidgetProvider.EXTRA_CLICK_TYPE, FlowDeskWidgetProvider.CLICK_EDIT)
            putExtra(FlowDeskWidgetProvider.EXTRA_TASK_JSON, task.toJson().toString())
        }
        rv.setOnClickFillInIntent(R.id.item_text_area, editFill)

        return rv
    }

    override fun getLoadingView(): RemoteViews? = null
    override fun getViewTypeCount(): Int = 1
    override fun getItemId(position: Int): Long = tasks.getOrNull(position)?.id?.hashCode()?.toLong() ?: position.toLong()
    override fun hasStableIds(): Boolean = true
}
