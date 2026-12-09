package com.jarvis.companion.network

import android.net.Uri
import com.jarvis.companion.security.JarvisKeystoreEd25519
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.sse.EventSource
import okhttp3.sse.EventSourceListener
import okhttp3.sse.EventSources
import org.json.JSONObject
import java.time.Instant
import java.util.concurrent.TimeUnit

data class PairingTicketPayload(
    val pairingId: String,
    val pairCode: String,
    val relayUrl: String,
    val hostFingerprint: String,
)

class JarvisRemoteClient(
    private val hostBaseUrl: String,
    private val identityStore: JarvisKeystoreEd25519,
) {
    private val http = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.SECONDS)
        .build()

    private val jsonType = "application/json; charset=utf-8".toMediaType()

    init {
        require(hostBaseUrl.startsWith("https://")) {
            "Plaintext HTTP host URLs are rejected. Encrypted HTTPS/TLS relay required."
        }
    }

    suspend fun completePairing(ticket: PairingTicketPayload, deviceName: String): String =
        withContext(Dispatchers.IO) {
            val identity = identityStore.getOrCreateIdentity()
            val ts = Instant.now().toString()
            val material = JarvisKeystoreEd25519.buildPairingSignatureMaterial(
                pairingId = ticket.pairingId,
                pairCode = ticket.pairCode,
                deviceName = deviceName,
                platform = "android",
                timestamp = ts,
            )
            val sig = identityStore.signCanonical(material)
            val bodyJson = JSONObject()
                .put("pairingId", ticket.pairingId)
                .put("pairCode", ticket.pairCode)
                .put("deviceName", deviceName)
                .put("platform", "android")
                .put("publicKeyPem", identity.publicKeyPem)
                .put("signatureBase64", sig)
                .put("timestamp", ts)
                .toString()

            val req = Request.Builder()
                .url("$hostBaseUrl/api/remote/pairing/complete")
                .post(bodyJson.toRequestBody(jsonType))
                .build()
            http.newCall(req).execute().use { resp ->
                val raw = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) error("Pairing failed (${resp.code}): $raw")
                JSONObject(raw).getString("id")
            }
        }

    suspend fun openShortLivedSession(deviceId: String): String = withContext(Dispatchers.IO) {
        val chalReq = Request.Builder()
            .url("$hostBaseUrl/api/remote/sessions/challenge")
            .post(JSONObject().put("deviceId", deviceId).toString().toRequestBody(jsonType))
            .build()
        val challengeJson = http.newCall(chalReq).execute().use { resp ->
            val raw = resp.body?.string().orEmpty()
            if (!resp.isSuccessful) error("Challenge rejected: $raw")
            JSONObject(raw)
        }

        val challengeId = challengeJson.getString("challengeId")
        val nonce = challengeJson.getString("nonce")
        val material = JarvisKeystoreEd25519.buildChallengeSignatureMaterial(challengeId, nonce, deviceId)
        val sig = identityStore.signCanonical(material)

        val openReq = Request.Builder()
            .url("$hostBaseUrl/api/remote/sessions/open")
            .post(
                JSONObject()
                    .put("deviceId", deviceId)
                    .put("challengeId", challengeId)
                    .put("nonce", nonce)
                    .put("signatureBase64", sig)
                    .toString()
                    .toRequestBody(jsonType)
            )
            .build()
        val token = http.newCall(openReq).execute().use { resp ->
            val raw = resp.body?.string().orEmpty()
            if (!resp.isSuccessful) error("Session open failed: $raw")
            JSONObject(raw).getString("sessionToken")
        }
        identityStore.saveShortLivedSessionToken(token)
        token
    }

    suspend fun executeCommand(payload: JSONObject): JSONObject = withContext(Dispatchers.IO) {
        val token = identityStore.readShortLivedSessionToken()
            ?: error("No active short-lived session token.")
        val req = Request.Builder()
            .url("$hostBaseUrl/api/remote/gateway/command")
            .header("Authorization", "Bearer $token")
            .post(payload.toString().toRequestBody(jsonType))
            .build()
        http.newCall(req).execute().use { resp ->
            val raw = resp.body?.string().orEmpty()
            if (resp.code == 401) {
                identityStore.clearSession()
            }
            if (!resp.isSuccessful) error("Gateway command failed (${resp.code}): $raw")
            JSONObject(raw)
        }
    }

    fun subscribePushEvents(
        onEvent: (type: String, payload: JSONObject) -> Unit,
        onError: (Throwable?) -> Unit,
    ): EventSource {
        val token = identityStore.readShortLivedSessionToken()
            ?: error("Cannot open companion push stream without short-lived bearer token.")
        val req = Request.Builder()
            .url("$hostBaseUrl/api/remote/companion/events")
            .header("Authorization", "Bearer $token")
            .build()
        return EventSources.createFactory(http).newEventSource(
            req,
            object : EventSourceListener() {
                override fun onEvent(
                    eventSource: EventSource,
                    id: String?,
                    type: String?,
                    data: String,
                ) {
                    val obj = JSONObject(data)
                    onEvent(obj.optString("type"), obj.optJSONObject("payload") ?: JSONObject())
                }

                override fun onFailure(eventSource: EventSource, t: Throwable?, response: Response?) {
                    onError(t)
                }
            }
        )
    }

    companion object {
        fun parsePairingUri(rawUri: String): PairingTicketPayload {
            val uri = Uri.parse(rawUri.trim())
            require(uri.scheme == "jarvis" && uri.host == "pair") {
                "Invalid JARVIS pairing URI scheme."
            }
            val pairingId = uri.getQueryParameter("pairingId").orEmpty()
            val pairCode = uri.getQueryParameter("pairCode").orEmpty()
            val relayUrl = uri.getQueryParameter("relayUrl").orEmpty()
            val fingerprint = uri.getQueryParameter("hostFingerprint").orEmpty()
            require(pairingId.isNotBlank() && pairCode.isNotBlank()) {
                "Pairing URI missing pairingId or pairCode."
            }
            return PairingTicketPayload(
                pairingId = pairingId,
                pairCode = pairCode,
                relayUrl = relayUrl,
                hostFingerprint = fingerprint,
            )
        }
    }
}
