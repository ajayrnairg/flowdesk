package com.flowdesk.widget

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity() {

    private val executor = Executors.newSingleThreadExecutor()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        val input = findViewById<EditText>(R.id.input_token)
        val status = findViewById<TextView>(R.id.txt_status)
        val btnSave = findViewById<Button>(R.id.btn_save)
        val btnAddTask = findViewById<Button>(R.id.btn_quick_add)
        val btnOpenWeb = findViewById<Button>(R.id.btn_open_web)
        val btnClear = findViewById<Button>(R.id.btn_disconnect)

        val existingToken = Prefs.getToken(this)
        if (existingToken.isNotEmpty()) {
            input.setText("${Prefs.getBaseUrl(this)}/tasks/widget-feed?token=$existingToken")
            val cached = Prefs.loadFeed(this, Prefs.getActiveScope(this))
            status.text = if (cached != null) {
                "Connected · ${cached.counts.daily} Today · ${cached.counts.weekly} Week · ${cached.counts.monthly} Month"
            } else {
                "Connected · Tap 'Save & Sync' to refresh"
            }
        } else {
            status.text = "Not connected yet"
        }

        btnSave.setOnClickListener {
            val raw = input.text.toString()
            if (!Prefs.saveFromInput(this, raw)) {
                Toast.makeText(this, "Paste your full Widget Feed URL or token from Settings", Toast.LENGTH_LONG).show()
                return@setOnClickListener
            }

            btnSave.isEnabled = false
            status.text = "Testing connection (Render may take ~20s if asleep)..."

            executor.execute {
                val res = ApiClient.fetchFeed(this, Prefs.getActiveScope(this))
                FlowDeskWidgetProvider.triggerRefresh(this)
                runOnUiThread {
                    btnSave.isEnabled = true
                    if (res.ok && res.data != null) {
                        val c = res.data.counts
                        status.text = "Connected! ${c.daily} Today · ${c.weekly} Week · ${c.monthly} Month (${c.overdue} overdue)"
                        Toast.makeText(this, "Synced! Long-press home screen → Widgets → FlowDesk", Toast.LENGTH_LONG).show()
                    } else {
                        status.text = "Error: ${res.error}"
                    }
                }
            }
        }

        btnAddTask.setOnClickListener {
            if (!Prefs.isConfigured(this)) {
                Toast.makeText(this, "Connect your token first", Toast.LENGTH_SHORT).show()
                return@setOnClickListener
            }
            startActivity(
                Intent(this, QuickTaskActivity::class.java).apply {
                    putExtra(QuickTaskActivity.EXTRA_MODE, QuickTaskActivity.MODE_CREATE)
                    putExtra(QuickTaskActivity.EXTRA_DEFAULT_SCOPE, Prefs.getActiveScope(this@MainActivity))
                },
            )
        }

        btnOpenWeb.setOnClickListener {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(Prefs.WEB_PLANNER_URL)))
        }

        btnClear.setOnClickListener {
            Prefs.clearAuth(this)
            input.setText("")
            status.text = "Disconnected"
            FlowDeskWidgetProvider.triggerRefresh(this)
        }
    }
}
