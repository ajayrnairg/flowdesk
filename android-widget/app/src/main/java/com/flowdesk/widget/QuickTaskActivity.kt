package com.flowdesk.widget

import android.os.Bundle
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import org.json.JSONObject
import java.time.LocalDate
import java.util.concurrent.Executors

/**
 * Lightweight translucent popup dialog launched directly over the home screen
 * for Create / Edit / Delete task actions from the FlowDesk widget.
 */
class QuickTaskActivity : AppCompatActivity() {

    private val executor = Executors.newSingleThreadExecutor()

    private var mode = MODE_CREATE
    private var editingTask: WidgetTask? = null

    private var selectedScope = "DAILY"
    private var selectedPriority = "MEDIUM"
    private var selectedStart: String? = LocalDate.now().toString()
    private var selectedDue: String? = null

    private lateinit var titleInput: EditText
    private lateinit var notesInput: EditText
    private lateinit var dateSummary: TextView
    private lateinit var btnSave: Button
    private lateinit var btnDelete: Button

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_quick_task)

        mode = intent.getStringExtra(EXTRA_MODE) ?: MODE_CREATE
        val heading = findViewById<TextView>(R.id.popup_heading)
        titleInput = findViewById(R.id.popup_title)
        notesInput = findViewById(R.id.popup_notes)
        dateSummary = findViewById(R.id.popup_date_summary)
        btnSave = findViewById(R.id.popup_btn_save)
        btnDelete = findViewById(R.id.popup_btn_delete)

        if (mode == MODE_EDIT) {
            val raw = intent.getStringExtra(EXTRA_TASK_JSON)
            editingTask = raw?.let { runCatching { WidgetTask.fromJson(JSONObject(it)) }.getOrNull() }
            val t = editingTask
            if (t == null) {
                finish()
                return
            }
            heading.text = "Edit Task"
            titleInput.setText(t.title)
            notesInput.setText(t.notes ?: "")
            selectedScope = t.scope
            selectedPriority = t.priority
            selectedStart = t.startDate
            selectedDue = t.dueDate
            btnSave.text = "Save"
            btnDelete.visibility = View.VISIBLE
        } else {
            heading.text = "Quick Add Task"
            selectedScope = intent.getStringExtra(EXTRA_DEFAULT_SCOPE) ?: Prefs.getActiveScope(this)
            selectedPriority = "MEDIUM"
            selectedStart = LocalDate.now().toString()
            selectedDue = null
            btnSave.text = "Add"
            btnDelete.visibility = View.GONE
            titleInput.requestFocus()
        }

        // Dismiss when tapping dark backdrop
        findViewById<View>(R.id.popup_backdrop).setOnClickListener { finish() }
        findViewById<View>(R.id.popup_card).setOnClickListener { /* consume */ }
        findViewById<Button>(R.id.popup_btn_cancel).setOnClickListener { finish() }

        // Scope chips
        findViewById<Button>(R.id.chip_scope_daily).setOnClickListener { selectedScope = "DAILY"; updateChips() }
        findViewById<Button>(R.id.chip_scope_weekly).setOnClickListener { selectedScope = "WEEKLY"; updateChips() }
        findViewById<Button>(R.id.chip_scope_monthly).setOnClickListener { selectedScope = "MONTHLY"; updateChips() }

        // Priority chips
        findViewById<Button>(R.id.chip_prio_high).setOnClickListener { selectedPriority = "HIGH"; updateChips() }
        findViewById<Button>(R.id.chip_prio_medium).setOnClickListener { selectedPriority = "MEDIUM"; updateChips() }
        findViewById<Button>(R.id.chip_prio_low).setOnClickListener { selectedPriority = "LOW"; updateChips() }

        // Start date chips
        findViewById<Button>(R.id.chip_start_today).setOnClickListener {
            selectedStart = LocalDate.now().toString(); updateDateLabel()
        }
        findViewById<Button>(R.id.chip_start_tmrw).setOnClickListener {
            selectedStart = LocalDate.now().plusDays(1).toString(); updateDateLabel()
        }
        findViewById<Button>(R.id.chip_start_week).setOnClickListener {
            selectedStart = LocalDate.now().plusDays(7).toString(); updateDateLabel()
        }
        findViewById<Button>(R.id.chip_start_none).setOnClickListener {
            selectedStart = null; updateDateLabel()
        }

        // Due date chips (relative to start date or today)
        fun baseDate(): LocalDate = selectedStart?.let { runCatching { LocalDate.parse(it) }.getOrNull() } ?: LocalDate.now()
        findViewById<Button>(R.id.chip_due_none).setOnClickListener {
            selectedDue = null; updateDateLabel()
        }
        findViewById<Button>(R.id.chip_due_3d).setOnClickListener {
            selectedDue = baseDate().plusDays(3).toString(); updateDateLabel()
        }
        findViewById<Button>(R.id.chip_due_7d).setOnClickListener {
            selectedDue = baseDate().plusDays(7).toString(); updateDateLabel()
        }
        findViewById<Button>(R.id.chip_due_30d).setOnClickListener {
            selectedDue = baseDate().plusDays(30).toString(); updateDateLabel()
        }

        btnSave.setOnClickListener { submit() }
        btnDelete.setOnClickListener { removeTask() }

        updateChips()
        updateDateLabel()
    }

    private fun updateChips() {
        styleChip(R.id.chip_scope_daily, selectedScope == "DAILY")
        styleChip(R.id.chip_scope_weekly, selectedScope == "WEEKLY")
        styleChip(R.id.chip_scope_monthly, selectedScope == "MONTHLY")

        styleChip(R.id.chip_prio_high, selectedPriority == "HIGH")
        styleChip(R.id.chip_prio_medium, selectedPriority == "MEDIUM")
        styleChip(R.id.chip_prio_low, selectedPriority == "LOW")
    }

    private fun styleChip(id: Int, selected: Boolean) {
        val btn = findViewById<Button>(id)
        btn.setBackgroundResource(if (selected) R.drawable.bg_tab_selected else R.drawable.bg_tab_unselected)
        btn.setTextColor(if (selected) 0xFFFFFFFF.toInt() else 0xFF334155.toInt())
    }

    private fun updateDateLabel() {
        val s = selectedStart ?: "None"
        val d = selectedDue ?: "None"
        dateSummary.text = "Start: $s   ·   Due: $d"
    }

    private fun submit() {
        val title = titleInput.text.toString().trim()
        if (title.isEmpty()) {
            titleInput.error = "Title required"
            return
        }
        val notes = notesInput.text.toString().trim().ifEmpty { null }

        btnSave.isEnabled = false
        btnDelete.isEnabled = false

        executor.execute {
            val ok: Boolean
            val err: String?
            if (mode == MODE_EDIT && editingTask != null) {
                val res = ApiClient.updateTask(
                    this, editingTask!!.id, title, notes, selectedScope, selectedPriority, selectedStart, selectedDue
                )
                ok = res.ok; err = res.error
            } else {
                val res = ApiClient.createTask(
                    this, title, notes, selectedScope, selectedPriority, selectedStart, selectedDue
                )
                ok = res.ok; err = res.error
            }

            if (ok) {
                // Switch widget view to the task's scope so user sees it right away
                Prefs.setActiveScope(this, selectedScope)
                ApiClient.fetchFeed(this, selectedScope)
                FlowDeskWidgetProvider.triggerRefresh(this)
            }

            runOnUiThread {
                if (ok) {
                    Toast.makeText(this, if (mode == MODE_EDIT) "Updated" else "Added!", Toast.LENGTH_SHORT).show()
                    finish()
                } else {
                    btnSave.isEnabled = true
                    btnDelete.isEnabled = true
                    Toast.makeText(this, err ?: "Failed", Toast.LENGTH_LONG).show()
                }
            }
        }
    }

    private fun removeTask() {
        val t = editingTask ?: return
        btnSave.isEnabled = false
        btnDelete.isEnabled = false

        executor.execute {
            val res = ApiClient.deleteTask(this, t.id)
            if (res.ok) {
                ApiClient.fetchFeed(this, Prefs.getActiveScope(this))
                FlowDeskWidgetProvider.triggerRefresh(this)
            }
            runOnUiThread {
                if (res.ok) {
                    Toast.makeText(this, "Deleted", Toast.LENGTH_SHORT).show()
                    finish()
                } else {
                    btnSave.isEnabled = true
                    btnDelete.isEnabled = true
                    Toast.makeText(this, res.error ?: "Delete failed", Toast.LENGTH_LONG).show()
                }
            }
        }
    }

    companion object {
        const val EXTRA_MODE = "mode"
        const val EXTRA_DEFAULT_SCOPE = "default_scope"
        const val EXTRA_TASK_JSON = "task_json"
        const val MODE_CREATE = "create"
        const val MODE_EDIT = "edit"
    }
}
