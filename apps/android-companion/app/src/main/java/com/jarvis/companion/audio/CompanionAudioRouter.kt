package com.jarvis.companion.audio

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import android.os.Build

enum class CompanionAudioMode(val wireValue: String, val label: String) {
    BLUETOOTH_HEADSET("BLUETOOTH_HEADSET", "Bluetooth Headset / Earbuds"),
    PHONE_SPEAKER("PHONE_SPEAKER", "Phone Speaker"),
    PHONE_EARPIECE("PHONE_EARPIECE", "Phone Earpiece"),
    HOST_DEFAULT("HOST_DEFAULT", "Windows Host Audio"),
}

data class AudioEndpointOption(
    val id: Int,
    val name: String,
    val mode: CompanionAudioMode,
)

class CompanionAudioRouter(context: Context) {
    private val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager

    fun listAvailableEndpoints(): List<AudioEndpointOption> {
        val devices = audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
        return devices.mapNotNull { info ->
            val mode = when (info.type) {
                AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
                AudioDeviceInfo.TYPE_BLE_HEADSET,
                AudioDeviceInfo.TYPE_BLUETOOTH_A2DP -> CompanionAudioMode.BLUETOOTH_HEADSET
                AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> CompanionAudioMode.PHONE_SPEAKER
                AudioDeviceInfo.TYPE_BUILTIN_EARPIECE -> CompanionAudioMode.PHONE_EARPIECE
                else -> null
            } ?: return@mapNotNull null
            AudioEndpointOption(
                id = info.id,
                name = info.productName?.toString().orEmpty().ifBlank { mode.label },
                mode = mode,
            )
        }
    }

    fun selectCommunicationRoute(mode: CompanionAudioMode): String {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val targetType = when (mode) {
                CompanionAudioMode.BLUETOOTH_HEADSET -> AudioDeviceInfo.TYPE_BLE_HEADSET
                CompanionAudioMode.PHONE_SPEAKER -> AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
                CompanionAudioMode.PHONE_EARPIECE -> AudioDeviceInfo.TYPE_BUILTIN_EARPIECE
                CompanionAudioMode.HOST_DEFAULT -> {
                    audioManager.clearCommunicationDevice()
                    return "Cleared mobile audio route (Windows host default)"
                }
            }
            val candidate = audioManager.availableCommunicationDevices.firstOrNull {
                it.type == targetType ||
                    (mode == CompanionAudioMode.BLUETOOTH_HEADSET &&
                        it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO)
            }
            if (candidate != null) {
                audioManager.setCommunicationDevice(candidate)
                return candidate.productName?.toString().orEmpty().ifBlank { mode.label }
            }
        }
        audioManager.isSpeakerphoneOn = (mode == CompanionAudioMode.PHONE_SPEAKER)
        return mode.label
    }

    fun playPcmWavBytes(wavBytes: ByteArray) {
        if (wavBytes.size <= 44) return
        val pcm = wavBytes.copyOfRange(44, wavBytes.size)
        val track = AudioTrack.Builder()
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ASSISTANT)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
            )
            .setAudioFormat(
                AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(24000)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build()
            )
            .setTransferMode(AudioTrack.MODE_STATIC)
            .setBufferSizeInBytes(pcm.size)
            .build()
        track.write(pcm, 0, pcm.size)
        track.play()
    }
}
