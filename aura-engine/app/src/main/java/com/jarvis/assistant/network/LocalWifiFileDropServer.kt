package com.jarvis.assistant.network

import android.os.Environment
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.OutputStream
import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.random.Random

/**
 * Upgrade #58: Offline Local Wi-Fi File Drop Server ("AirDrop for PC / Laptop / iPhone").
 *
 * Starts a zero-dependency PIN-protected HTTP server on `0.0.0.0:8899` so any PC, Mac, or phone
 * on the same Wi-Fi/Hotspot can download phone files (including `JARVIS_Highlights` MP4s, PDFs,
 * Downloads) or upload files directly into `Download/JARVIS_Drop` at full local Wi-Fi speed!
 */
object LocalWifiFileDropServer {
    private const val PORT = 8899
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val running = AtomicBoolean(false)
    private var serverSocket: ServerSocket? = null
    private var acceptJob: Job? = null

    @Volatile
    private var sessionPin: String = "1234"

    fun isRunning(): Boolean = running.get()

    fun stopServer(): JSONObject {
        val wasRunning = running.getAndSet(false)
        try { serverSocket?.close() } catch (_: Exception) {}
        serverSocket = null
        acceptJob?.cancel()
        acceptJob = null
        return JSONObject().apply {
            put("status", "success")
            put("running", false)
            put("message", if (wasRunning) "Local Wi-Fi File Drop Server stopped." else "File Drop Server was already off.")
        }
    }

    fun handleCommand(action: String, customPin: String): JSONObject {
        return when (action.trim().lowercase(Locale.ROOT)) {
            "stop", "off", "disable" -> stopServer()

            "start", "on", "enable" -> {
                if (running.get()) {
                    val ip = detectLocalIpv4()
                    return JSONObject().apply {
                        put("status", "success")
                        put("running", true)
                        put("url", "http://$ip:$PORT/?pin=$sessionPin")
                        put("pin", sessionPin)
                        put("message", "Wi-Fi File Drop already active at http://$ip:$PORT (PIN: $sessionPin).")
                    }
                }
                sessionPin = customPin.filter { it.isDigit() }.takeIf { it.length in 4..8 }
                    ?: Random.nextInt(1000, 9999).toString()

                return try {
                    val ss = ServerSocket(PORT)
                    serverSocket = ss
                    running.set(true)
                    acceptJob = scope.launch {
                        while (isActive && running.get()) {
                            val client = try { ss.accept() } catch (_: Exception) { break }
                            launch { handleClientSocket(client) }
                        }
                    }
                    val ip = detectLocalIpv4()
                    JSONObject().apply {
                        put("status", "success")
                        put("running", true)
                        put("url", "http://$ip:$PORT/?pin=$sessionPin")
                        put("pin", sessionPin)
                        put("drop_folder", getDropDir().absolutePath)
                        put("message", "Wi-Fi File Drop ON! Open http://$ip:$PORT on your PC/Laptop and enter PIN $sessionPin.")
                    }
                } catch (e: Exception) {
                    running.set(false)
                    JSONObject().put("status", "error").put("message", "Could not bind port $PORT: ${e.message}")
                }
            }

            else -> {
                val ip = detectLocalIpv4()
                JSONObject().apply {
                    put("status", "success")
                    put("running", running.get())
                    put("url", if (running.get()) "http://$ip:$PORT/?pin=$sessionPin" else "")
                    put("pin", if (running.get()) sessionPin else "")
                }
            }
        }
    }

    private fun getDropDir(): File {
        return File(
            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
            "JARVIS_Drop"
        ).apply { mkdirs() }
    }

    private fun listShareableFiles(): List<File> {
        val dirs = listOf(
            getDropDir(),
            File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES), "JARVIS_Highlights"),
            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
            File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS), "JARVIS_Finance")
        )
        val out = ArrayList<File>()
        for (d in dirs) {
            if (!d.exists()) continue
            d.listFiles()?.filter { it.isFile && it.length() > 0 }
                ?.sortedByDescending { it.lastModified() }
                ?.take(20)
                ?.let { out.addAll(it) }
        }
        return out.distinctBy { it.absolutePath }.take(40)
    }

    private fun handleClientSocket(socket: Socket) {
        socket.use { sock ->
            sock.soTimeout = 20_000
            val input = BufferedInputStream(sock.getInputStream())
            val output = sock.getOutputStream()

            val headerBytes = ByteArrayOutputStream()
            var prev3 = 0; var prev2 = 0; var prev1 = 0
            while (headerBytes.size() < 16_384) {
                val b = input.read()
                if (b == -1) break
                headerBytes.write(b)
                if (prev3 == '\r'.code && prev2 == '\n'.code && prev1 == '\r'.code && b == '\n'.code) break
                prev3 = prev2; prev2 = prev1; prev1 = b
            }
            val headerStr = headerBytes.toString("UTF-8")
            val lines = headerStr.split("\r\n")
            val reqLine = lines.firstOrNull().orEmpty().split(" ")
            if (reqLine.size < 2) return
            val method = reqLine[0]
            val fullPath = reqLine[1]
            val qIdx = fullPath.indexOf('?')
            val path = if (qIdx >= 0) fullPath.substring(0, qIdx) else fullPath
            val query = if (qIdx >= 0) fullPath.substring(qIdx + 1) else ""
            val params = parseQuery(query)

            if (params["pin"] != sessionPin) {
                sendHtml(output, 401, """
                    <html><body style='background:#0b0f19;color:#e2e8f0;font-family:sans-serif;padding:40px;text-align:center'>
                    <h2>JARVIS Local Wi-Fi File Drop</h2>
                    <form method='GET' action='/'>
                      <input name='pin' placeholder='Enter 4-digit PIN' style='padding:10px;font-size:18px;border-radius:8px'/>
                      <button type='submit' style='padding:10px 18px;font-size:18px;background:#00e5ff;border:none;border-radius:8px'>Unlock</button>
                    </form></body></html>
                """.trimIndent())
                return
            }

            if (method == "POST" && path == "/upload") {
                val contentLen = lines.firstOrNull { it.lowercase(Locale.ROOT).startsWith("content-length:") }
                    ?.substringAfter(":")?.trim()?.toIntOrNull() ?: 0
                val rawFilename = params["name"]?.replace(Regex("[^A-Za-z0-9._ -]"), "_")?.takeIf { it.isNotBlank() }
                    ?: "PC_Drop_${System.currentTimeMillis()}.bin"
                val dest = File(getDropDir(), rawFilename)
                FileOutputStream(dest).use { fos ->
                    var rem = contentLen
                    val buf = ByteArray(16_384)
                    while (rem > 0) {
                        val r = input.read(buf, 0, minOf(buf.size, rem))
                        if (r <= 0) break
                        fos.write(buf, 0, r)
                        rem -= r
                    }
                }
                sendHtml(output, 200, "Saved ${dest.name} (${dest.length()} bytes)")
                return
            }

            if (method == "GET" && path == "/download") {
                val idx = params["idx"]?.toIntOrNull() ?: -1
                val files = listShareableFiles()
                if (idx !in files.indices) {
                    sendHtml(output, 404, "File not found.")
                    return
                }
                val f = files[idx]
                val hdr = "HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\nContent-Length: ${f.length()}\r\nContent-Disposition: attachment; filename=\"${f.name}\"\r\nConnection: close\r\n\r\n"
                output.write(hdr.toByteArray())
                f.inputStream().use { fis -> fis.copyTo(output, 32_768) }
                output.flush()
                return
            }

            val files = listShareableFiles()
            val listHtml = buildString {
                for ((i, f) in files.withIndex()) {
                    val kb = f.length() / 1024
                    append("<li style='margin:10px 0'><a style='color:#38bdf8' href='/download?pin=$sessionPin&idx=$i'>${f.name}</a> <small>(${kb} KB)</small></li>")
                }
            }
            sendHtml(output, 200, """
                <html><head><meta charset='utf-8'><title>JARVIS Wi-Fi File Drop</title></head>
                <body style='background:#0b0f19;color:#f1f5f9;font-family:sans-serif;max-width:720px;margin:24px auto;padding:20px'>
                  <h2 style='color:#00e5ff'>JARVIS Local Wi-Fi File Drop</h2>
                  <div style='background:#162032;padding:16px;border-radius:12px;margin-bottom:20px'>
                    <h3>Send File from PC/Phone to JARVIS (`Download/JARVIS_Drop`)</h3>
                    <input type='file' id='f'/>
                    <button onclick='up()' style='padding:8px 16px;background:#00e5ff;border:none;border-radius:8px;font-weight:bold'>Upload Now</button>
                    <p id='st'></p>
                  </div>
                  <h3>Download Phone Files & Highlights</h3>
                  <ul>$listHtml</ul>
                  <script>
                    async function up(){
                      const el=document.getElementById('f');
                      if(!el.files.length) return;
                      const file=el.files[0];
                      document.getElementById('st').innerText='Uploading '+file.name+'...';
                      const r=await fetch('/upload?pin=$sessionPin&name='+encodeURIComponent(file.name),{method:'POST',body:file});
                      document.getElementById('st').innerText=await r.text();
                      setTimeout(()=>location.reload(),900);
                    }
                  </script>
                </body></html>
            """.trimIndent())
        }
    }

    private fun sendHtml(out: OutputStream, code: Int, html: String) {
        val bytes = html.toByteArray(Charsets.UTF_8)
        val status = if (code == 200) "200 OK" else if (code == 401) "401 Unauthorized" else "404 Not Found"
        val hdr = "HTTP/1.1 $status\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: ${bytes.size}\r\nConnection: close\r\n\r\n"
        out.write(hdr.toByteArray())
        out.write(bytes)
        out.flush()
    }

    private fun parseQuery(q: String): Map<String, String> {
        val map = HashMap<String, String>()
        for (part in q.split("&")) {
            val kv = part.split("=", limit = 2)
            if (kv.size == 2) {
                map[URLDecoder.decode(kv[0], "UTF-8")] = URLDecoder.decode(kv[1], "UTF-8")
            }
        }
        return map
    }

    private fun detectLocalIpv4(): String {
        return try {
            val interfaces = NetworkInterface.getNetworkInterfaces()
            while (interfaces.hasMoreElements()) {
                val nif = interfaces.nextElement()
                if (!nif.isUp || nif.isLoopback) continue
                val addrs = nif.inetAddresses
                while (addrs.hasMoreElements()) {
                    val addr = addrs.nextElement()
                    if (addr is Inet4Address && !addr.isLoopbackAddress) {
                        return addr.hostAddress ?: "127.0.0.1"
                    }
                }
            }
            "127.0.0.1"
        } catch (_: Exception) {
            "127.0.0.1"
        }
    }
}
