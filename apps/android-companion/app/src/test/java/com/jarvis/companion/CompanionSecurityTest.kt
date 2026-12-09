package com.jarvis.companion

import com.jarvis.companion.security.JarvisKeystoreEd25519
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class CompanionSecurityTest {
    @Test
    fun canonicalSignatureMaterialsMatchHostExpectation() {
        val pairMaterial = JarvisKeystoreEd25519.buildPairingSignatureMaterial(
            pairingId = "pair_abc123",
            pairCode = "a1b2c3d4",
            deviceName = "Pixel 9 Pro",
            platform = "android",
            timestamp = "2026-12-09T01:00:00Z"
        )
        assertEquals("pair_abc123|A1B2C3D4|Pixel 9 Pro|android|2026-12-09T01:00:00Z", pairMaterial)

        val chalMaterial = JarvisKeystoreEd25519.buildChallengeSignatureMaterial(
            challengeId = "rchal_01",
            nonce = "deadbeefcafebabe",
            deviceId = "rdev_99"
        )
        assertEquals("rchal_01|deadbeefcafebabe|rdev_99", chalMaterial)
    }

    @Test
    fun spkiPemEncodingWrapsCorrectly() {
        val pem = JarvisKeystoreEd25519.encodeSpkiPem(byteArrayOf(1, 2, 3, 4))
        assertTrue(pem.startsWith("-----BEGIN PUBLIC KEY-----"))
        assertTrue(pem.endsWith("-----END PUBLIC KEY-----"))
    }
}
