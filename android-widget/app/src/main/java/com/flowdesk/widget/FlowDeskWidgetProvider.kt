package com.flowdesk.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews
import java.util.concurrent.Executors

class FlowDeskWidgetProvider : AppWidgetProvider() {

    override fun onAppWidgetOptionsChanged(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetId: Int,
        newOptions: Bundle,
    ) {
        super.onAppWidgetOptionsChanged(context, appWidgetManager, appWidgetId, newOptions)
        // Re-render responsively whenever the user resizes the widget on their home screen
        appWidgetManager.updateAppWidget(appWidgetId, buildViews(context, appWidgetId, appWidgetManager))
    }

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray,
    ) {
        // Render cached state immediately, then refresh in background
        renderAll(context, appWidgetManager, appWidgetIds)
        val pending = goAsync()
        executor.execute {
            try {
                if (Prefs.isConfigured(context)) {
                    ApiClient.fetchFeed(context, Prefs.getActiveScope(context))
                }
                renderAll(context, appWidgetManager, appWidgetIds)
                appWidgetManager.notifyAppWidgetViewDataChanged(appWidgetIds, R.id.widget_list)
            } finally {
                pending.finish()
            }
        }
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        val mgr = AppWidgetManager.getInstance(context)
        val ids = mgr.getAppWidgetIds(ComponentName(context, FlowDeskWidgetProvider::class.java))
        if (ids.isEmpty()) return

        when (intent.action) {
            ACTION_REFRESH -> {
                val pending = goAsync()
                executor.execute {
                    try {
                        ApiClient.fetchFeed(context, Prefs.getActiveScope(context))
                        renderAll(context, mgr, ids)
                        mgr.notifyAppWidgetViewDataChanged(ids, R.id.widget_list)
                    } finally {
                        pending.finish()
                    }
                }
            }

            ACTION_SET_SCOPE -> {
                val newScope = intent.getStringExtra(EXTRA_SCOPE) ?: return
                Prefs.setActiveScope(context, newScope)
                // Instant UI switch from cache, then fetch fresh data
                renderAll(context, mgr, ids)
                mgr.notifyAppWidgetViewDataChanged(ids, R.id.widget_list)

                val pending = goAsync()
                executor.execute {
                    try {
                        ApiClient.fetchFeed(context, newScope)
                        renderAll(context, mgr, ids)
                        mgr.notifyAppWidgetViewDataChanged(ids, R.id.widget_list)
                    } finally {
                        pending.finish()
                    }
                }
            }

            ACTION_LIST_CLICK -> {
                val clickType = intent.getStringExtra(EXTRA_CLICK_TYPE) ?: return
                if (clickType == CLICK_TOGGLE) {
                    val taskId = intent.getStringExtra(EXTRA_TASK_ID) ?: return
                    val newDone = intent.getBooleanExtra(EXTRA_NEW_DONE, false)
                    val scope = Prefs.getActiveScope(context)

                    // Optimistic update so home screen feels instant
                    Prefs.optimisticToggle(context, scope, taskId, newDone)
                    renderAll(context, mgr, ids)
                    mgr.notifyAppWidgetViewDataChanged(ids, R.id.widget_list)

                    val pending = goAsync()
                    executor.execute {
                        try {
                            ApiClient.toggleTask(context, taskId, newDone)
                            ApiClient.fetchFeed(context, scope)
                            renderAll(context, mgr, ids)
                            mgr.notifyAppWidgetViewDataChanged(ids, R.id.widget_list)
                        } finally {
                            pending.finish()
                        }
                    }
                } else if (clickType == CLICK_EDIT) {
                    val taskJson = intent.getStringExtra(EXTRA_TASK_JSON) ?: return
                    val editIntent = Intent(context, QuickTaskActivity::class.java).apply {
                        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                        putExtra(QuickTaskActivity.EXTRA_MODE, QuickTaskActivity.MODE_EDIT)
                        putExtra(QuickTaskActivity.EXTRA_TASK_JSON, taskJson)
                    }
                    context.startActivity(editIntent)
                }
            }
        }
    }

    companion object {
        private val executor = Executors.newSingleThreadExecutor()

        const val ACTION_REFRESH = "com.flowdesk.widget.ACTION_REFRESH"
        const val ACTION_SET_SCOPE = "com.flowdesk.widget.ACTION_SET_SCOPE"
        const val ACTION_LIST_CLICK = "com.flowdesk.widget.ACTION_LIST_CLICK"

        const val EXTRA_SCOPE = "scope"
        const val EXTRA_CLICK_TYPE = "click_type"
        const val EXTRA_TASK_ID = "task_id"
        const val EXTRA_NEW_DONE = "new_done"
        const val EXTRA_TASK_JSON = "task_json"

        const val CLICK_TOGGLE = "toggle"
        const val CLICK_EDIT = "edit"

        fun triggerRefresh(context: Context) {
            val mgr = AppWidgetManager.getInstance(context)
            val ids = mgr.getAppWidgetIds(ComponentName(context, FlowDeskWidgetProvider::class.java))
            if (ids.isEmpty()) return
            executor.execute {
                if (Prefs.isConfigured(context)) {
                    ApiClient.fetchFeed(context, Prefs.getActiveScope(context))
                }
                renderAll(context, mgr, ids)
                mgr.notifyAppWidgetViewDataChanged(ids, R.id.widget_list)
            }
        }

        fun renderAll(context: Context, mgr: AppWidgetManager, ids: IntArray) {
            ids.forEach { id ->
                val views = buildViews(context, id, mgr)
                mgr.updateAppWidget(id, views)
            }
        }

        private fun buildViews(
            context: Context,
            appWidgetId: Int,
            mgr: AppWidgetManager,
        ): RemoteViews {
            val views = RemoteViews(context.packageName, R.layout.widget_flowdesk)
            val configured = Prefs.isConfigured(context)
            val scope = Prefs.getActiveScope(context)
            val feed = if (configured) Prefs.loadFeed(context, scope) else null
            val lastErr = Prefs.getLastError(context)

            // Responsive sizing based on actual launcher dimensions
            val options = mgr.getAppWidgetOptions(appWidgetId)
            val minWidthDp = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 250)
            val minHeightDp = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 180)
            val isNarrow = minWidthDp in 1..205
            val isShort = minHeightDp in 1..130
            val isTiny = minHeightDp in 1..85

            views.setViewVisibility(R.id.widget_tabs_row, if (isShort) View.GONE else View.VISIBLE)
            views.setViewVisibility(R.id.widget_subtitle, if (isTiny) View.GONE else View.VISIBLE)

            // Header title click -> open FlowDesk web PWA
            val openAppIntent = if (configured) {
                Intent(Intent.ACTION_VIEW, Uri.parse("${Prefs.WEB_PLANNER_URL}?tab=$scope"))
            } else {
                Intent(context, MainActivity::class.java)
            }
            views.setOnClickPendingIntent(
                R.id.widget_title_area,
                PendingIntent.getActivity(
                    context,
                    100 + appWidgetId,
                    openAppIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
                ),
            )

            // + button -> QuickTaskActivity popup (or MainActivity if not configured)
            val addIntent = if (configured) {
                Intent(context, QuickTaskActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                    putExtra(QuickTaskActivity.EXTRA_MODE, QuickTaskActivity.MODE_CREATE)
                    putExtra(QuickTaskActivity.EXTRA_DEFAULT_SCOPE, scope)
                }
            } else {
                Intent(context, MainActivity::class.java)
            }
            views.setOnClickPendingIntent(
                R.id.btn_add,
                PendingIntent.getActivity(
                    context,
                    200 + appWidgetId,
                    addIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
                ),
            )

            // Refresh button
            val refreshIntent = Intent(context, FlowDeskWidgetProvider::class.java).apply {
                action = ACTION_REFRESH
            }
            views.setOnClickPendingIntent(
                R.id.btn_refresh,
                PendingIntent.getBroadcast(
                    context,
                    300 + appWidgetId,
                    refreshIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
                ),
            )

            // Scope tabs (compact labels when narrow)
            bindTab(context, views, R.id.tab_daily, "DAILY", scope, feed?.counts?.daily ?: 0, isNarrow, 401)
            bindTab(context, views, R.id.tab_weekly, "WEEKLY", scope, feed?.counts?.weekly ?: 0, isNarrow, 402)
            bindTab(context, views, R.id.tab_monthly, "MONTHLY", scope, feed?.counts?.monthly ?: 0, isNarrow, 403)

            // Subtitle / progress
            if (!configured) {
                views.setTextViewText(R.id.widget_subtitle, "Tap to connect token")
                views.setViewVisibility(R.id.widget_empty, View.VISIBLE)
                views.setTextViewText(R.id.widget_empty, "Open FlowDesk Widget app to paste your Settings token.")
                views.setViewVisibility(R.id.widget_list, View.GONE)
                return views
            }

            val subtitle = when {
                feed != null -> {
                    val overduePart = if (feed.overdueCount > 0) " · ${feed.overdueCount} overdue" else ""
                    "${feed.doneCount}/${feed.totalCount} done$overduePart"
                }
                !lastErr.isNullOrBlank() -> lastErr
                else -> "Tap ↻ to sync"
            }
            views.setTextViewText(R.id.widget_subtitle, subtitle)

            // Bind scrollable RemoteViewsService ListView
            val svcIntent = Intent(context, TasksWidgetService::class.java).apply {
                putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId)
                data = Uri.parse(toUri(Intent.URI_INTENT_SCHEME))
            }
            views.setRemoteAdapter(R.id.widget_list, svcIntent)
            views.setEmptyView(R.id.widget_list, R.id.widget_empty)
            views.setTextViewText(
                R.id.widget_empty,
                when {
                    !lastErr.isNullOrBlank() && feed == null -> lastErr
                    scope == "DAILY" -> "All clear for today! Tap + to add."
                    scope == "WEEKLY" -> "No tasks this week."
                    else -> "No tasks this month."
                },
            )
            views.setViewVisibility(R.id.widget_list, View.VISIBLE)

            // Template PendingIntent (MUST be MUTABLE for fillInIntent on API 31+)
            val clickTemplate = Intent(context, FlowDeskWidgetProvider::class.java).apply {
                action = ACTION_LIST_CLICK
            }
            views.setPendingIntentTemplate(
                R.id.widget_list,
                PendingIntent.getBroadcast(
                    context,
                    500 + appWidgetId,
                    clickTemplate,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE,
                ),
            )
            return views
        }

        private fun bindTab(
            context: Context,
            views: RemoteViews,
            viewId: Int,
            tabScope: String,
            activeScope: String,
            count: Int,
            isNarrow: Boolean,
            reqCode: Int,
        ) {
            val baseLabel = if (isNarrow) {
                when (tabScope) {
                    "DAILY" -> "T"
                    "WEEKLY" -> "W"
                    else -> "M"
                }
            } else {
                when (tabScope) {
                    "DAILY" -> "Today"
                    "WEEKLY" -> "Week"
                    else -> "Month"
                }
            }
            val label = if (!isNarrow && count > 0) "$baseLabel ($count)" else baseLabel
            views.setTextViewText(viewId, label)

            val selected = tabScope == activeScope
            views.setInt(
                viewId,
                "setBackgroundResource",
                if (selected) R.drawable.bg_tab_selected else R.drawable.bg_tab_unselected,
            )
            views.setTextColor(
                viewId,
                if (selected) 0xFFFFFFFF.toInt() else 0xFF475569.toInt(),
            )

            val tabIntent = Intent(context, FlowDeskWidgetProvider::class.java).apply {
                action = ACTION_SET_SCOPE
                putExtra(EXTRA_SCOPE, tabScope)
            }
            views.setOnClickPendingIntent(
                viewId,
                PendingIntent.getBroadcast(
                    context,
                    reqCode,
                    tabIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
                ),
            )
        }
    }
}
