package com.jarvis.companion.security

import android.content.Context
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import java.security.KeyFactory
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.PrivateKey
import java.security.Signature
import java.security.spec.PKCS8EncodedKeySpec
import java.security.spec.X509EncodedKeySpec
import java.util.Base64

data class Ed25519CompanionIdentity(
    val publicKeyPem: String,
    val privateKey: PrivateKey,
)

class JarvisKeystoreEd25519(context: Context) {
    private val masterKey = MasterKey.Builder(context)
        .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
        .build()

    private val prefs = EncryptedSharedPreferences.create(
        context,
        "jarvis_companion_vault",
        masterKey,
        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
        EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
    )

    fun getOrCreateIdentity(): Ed25519CompanionIdentity {
        val savedPub = prefs.getString("ed25519_pub_b64", null)
        val savedPriv = prefs.getString("ed25519_priv_b64", null)
        if (savedPub != null && savedPriv != null) {
            val kf = KeyFactory.getInstance("Ed25519")
            val privKey = kf.generatePrivate(PKCS8EncodedKeySpec(Base64.getDecoder().decode(savedPriv)))
            val pubKey = kf.generatePublic(X509EncodedKeySpec(Base64.getDecoder().decode(savedPub)))
            return Ed25519CompanionIdentity(
                publicKeyPem = encodeSpkiPem(pubKey.encoded),
                privateKey = privKey,
            )
        }

        val kpg = KeyPairGenerator.getInstance("Ed25519")
        val pair: KeyPair = kpg.generateKeyPair()
        prefs.edit()
            .putString("ed25519_pub_b64", Base64.getEncoder().encodeToString(pair.public.encoded))
            .putString("ed25519_priv_b64", Base64.getEncoder().encodeToString(pair.private.encoded))
            .apply()

        return Ed25519CompanionIdentity(
            publicKeyPem = encodeSpkiPem(pair.public.encoded),
            privateKey = pair.private,
        )
    }

    fun signCanonical(message: String): String {
        val identity = getOrCreateIdentity()
        val signer = Signature.getInstance("Ed25519")
        signer.initSign(identity.privateKey)
        signer.update(message.toByteArray(Charsets.UTF_8))
        return Base64.getEncoder().encodeToString(signer.sign())
    }

    fun saveShortLivedSessionToken(token: String) {
        prefs.edit().putString("short_lived_session_token", token).apply()
    }

    fun readShortLivedSessionToken(): String? = prefs.getString("short_lived_session_token", null)

    fun clearSession() {
        prefs.edit().remove("short_lived_session_token").apply()
    }

    companion object {
        fun buildPairingSignatureMaterial(
            pairingId: String,
            pairCode: String,
            deviceName: String,
            platform: String,
            timestamp: String,
        ): String = "$pairingId|${pairCode.uppercase()}|$deviceName|$platform|$timestamp"

        fun buildChallengeSignatureMaterial(
            challengeId: String,
            nonce: String,
            deviceId: String,
        ): String = "$challengeId|$nonce|$deviceId"

        fun encodeSpkiPem(spkiDer: ByteArray): String {
            val b64 = Base64.getEncoder().encodeToString(spkiDer)
            val wrapped = b64.chunked(64).joinToString("\n")
            return "-----BEGIN PUBLIC KEY-----\n$wrapped\n-----END PUBLIC KEY-----"
        }
    }
}
