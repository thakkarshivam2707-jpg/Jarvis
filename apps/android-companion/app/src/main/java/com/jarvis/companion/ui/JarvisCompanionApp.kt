package com.jarvis.companion.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Headset
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.Security
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.jarvis.companion.audio.CompanionAudioMode

private val JarvisBg = Color(0xFF050811)
private val JarvisSurface = Color(0xFF0B1221)
private val JarvisCyan = Color(0xFF00E5FF)
private val JarvisCrimson = Color(0xFFF43F5E)

data class PendingApprovalUi(
    val id: String,
    val requestType: String,
    val target: String,
    val rationale: String,
)

@Composable
fun JarvisCompanionApp(initialPairUri: String? = null) {
    var selectedTab by remember { mutableIntStateOf(0) }
    var pairedDeviceName by remember { mutableStateOf("Pixel Companion (Android)") }
    var audioMode by remember { mutableStateOf(CompanionAudioMode.BLUETOOTH_HEADSET) }
    var pairingInput by remember { mutableStateOf(initialPairUri ?: "") }
    var voicePrompt by remember { mutableStateOf("") }
    val pendingApprovals = remember { mutableStateListOf<PendingApprovalUi>() }

    MaterialTheme(
        colorScheme = darkColorScheme(
            background = JarvisBg,
            surface = JarvisSurface,
            primary = JarvisCyan,
            error = JarvisCrimson,
        )
    ) {
        Scaffold(
            containerColor = JarvisBg,
            topBar = {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(Color(0xFF070C18))
                        .padding(horizontal = 16.dp, vertical = 14.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column {
                        Text("JARVIS Companion", color = Color.White, fontWeight = FontWeight.Bold)
                        Text(
                            "$pairedDeviceName · Outbound E2EE",
                            color = Color(0xFF94A3B8),
                            style = MaterialTheme.typography.bodySmall
                        )
                    }
                    Button(
                        onClick = { /* Invokes emergency.stop */ },
                        colors = ButtonDefaults.buttonColors(containerColor = JarvisCrimson),
                        modifier = Modifier.defaultMinSize(minHeight = 44.dp)
                    ) {
                        Text("Stop Host")
                    }
                }
            },
            bottomBar = {
                NavigationBar(containerColor = Color(0xFF070C18)) {
                    NavigationBarItem(
                        selected = selectedTab == 0,
                        onClick = { selectedTab = 0 },
                        icon = { Icon(Icons.Default.Security, contentDescription = "Status") },
                        label = { Text("Status") }
                    )
                    NavigationBarItem(
                        selected = selectedTab == 1,
                        onClick = { selectedTab = 1 },
                        icon = { Icon(Icons.Default.Mic, contentDescription = "Voice") },
                        label = { Text("Voice") }
                    )
                    NavigationBarItem(
                        selected = selectedTab == 2,
                        onClick = { selectedTab = 2 },
                        icon = { Icon(Icons.Default.Notifications, contentDescription = "Approvals") },
                        label = { Text("Approvals") }
                    )
                    NavigationBarItem(
                        selected = selectedTab == 3,
                        onClick = { selectedTab = 3 },
                        icon = { Icon(Icons.Default.Visibility, contentDescription = "Screen") },
                        label = { Text("Screen") }
                    )
                }
            }
        ) { innerPadding ->
            Column(
                modifier = Modifier
                    .padding(innerPadding)
                    .padding(16.dp)
                    .fillMaxSize(),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                when (selectedTab) {
                    0 -> {
                        Surface(
                            color = JarvisSurface,
                            shape = RoundedCornerShape(16.dp),
                            modifier = Modifier
                                .fillMaxWidth()
                                .border(1.dp, Color(0x3300E5FF), RoundedCornerShape(16.dp))
                        ) {
                            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                Text("Ed25519 Host Pairing", color = Color.White, fontWeight = FontWeight.SemiBold)
                                OutlinedTextField(
                                    value = pairingInput,
                                    onValueChange = { pairingInput = it },
                                    label = { Text("Paste or scan jarvis://pair URI") },
                                    modifier = Modifier.fillMaxWidth()
                                )
                                Button(
                                    onClick = { /* Complete Ed25519 pairing + open challenge session */ },
                                    modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 48.dp)
                                ) {
                                    Text("Pair with Host (Ed25519)")
                                }
                            }
                        }
                    }

                    1 -> {
                        Surface(
                            color = JarvisSurface,
                            shape = RoundedCornerShape(16.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Icon(Icons.Default.Headset, contentDescription = null, tint = JarvisCyan)
                                    Text("Phone & Bluetooth Audio Endpoint", color = Color.White, fontWeight = FontWeight.SemiBold)
                                }
                                CompanionAudioMode.entries.forEach { mode ->
                                    FilterChip(
                                        selected = audioMode == mode,
                                        onClick = { audioMode = mode },
                                        label = { Text(mode.label) }
                                    )
                                }
                                OutlinedTextField(
                                    value = voicePrompt,
                                    onValueChange = { voicePrompt = it },
                                    label = { Text("Voice command or TTS reply test") },
                                    modifier = Modifier.fillMaxWidth()
                                )
                                Button(
                                    onClick = { /* Execute voice.command with TTS audio routed to phone */ },
                                    modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 48.dp)
                                ) {
                                    Text("Send Remote Voice Command")
                                }
                            }
                        }
                    }

                    2 -> {
                        LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            items(pendingApprovals) { apr ->
                                Surface(color = JarvisSurface, shape = RoundedCornerShape(14.dp)) {
                                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                        Text("${apr.requestType} · ${apr.target}", color = JarvisCyan, fontWeight = FontWeight.SemiBold)
                                        Text(apr.rationale, color = Color.LightGray, style = MaterialTheme.typography.bodySmall)
                                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                            Button(onClick = { /* approvals.decide APPROVE */ }) {
                                                Icon(Icons.Default.CheckCircle, contentDescription = null)
                                                Spacer(Modifier.width(6.dp))
                                                Text("Approve")
                                            }
                                            OutlinedButton(onClick = { /* approvals.decide DENY */ }) {
                                                Text("Deny")
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    3 -> {
                        Surface(color = JarvisSurface, shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text("Redacted Screen Context", color = Color.White, fontWeight = FontWeight.SemiBold)
                                Text(
                                    "Requests DLP-scrubbed active window preview over E2EE tunnel. Secrets are stripped before leaving Windows host.",
                                    color = Color(0xFF94A3B8),
                                    style = MaterialTheme.typography.bodySmall
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
