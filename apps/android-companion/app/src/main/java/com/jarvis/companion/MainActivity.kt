package com.jarvis.companion

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import com.jarvis.companion.ui.JarvisCompanionApp

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val initialPairUri = intent?.dataString
        setContent {
            JarvisCompanionApp(initialPairUri = initialPairUri)
        }
    }
}
