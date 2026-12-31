param(
  [int]$Port = 16016,
  [switch]$LaunchApp,
  [string]$CstrikeDir = ""
)

$ErrorActionPreference = "Stop"
$RootDir = Split-Path -Parent $PSScriptRoot
$RootDirFull = ([System.IO.Path]::GetFullPath($RootDir)).TrimEnd('\') + '\'
$CstrikeDirFull = ""
if ([string]::IsNullOrWhiteSpace($CstrikeDir)) {
  $autoDir = Join-Path $RootDir "cstrike"
  if (Test-Path $autoDir -PathType Container) { $CstrikeDir = $autoDir }
}
if (-not [string]::IsNullOrWhiteSpace($CstrikeDir)) {
  $CstrikeDirFull = ([System.IO.Path]::GetFullPath($CstrikeDir)).TrimEnd('\') + '\'
}
$CacheDir = "D:\Antigravity\Cache\cs16-app"
if (-not (Test-Path $CacheDir)) {
  New-Item -ItemType Directory -Force -Path $CacheDir | Out-Null
}

function Disable-EdgeMouseGesture {
  param(
    [Parameter(Mandatory = $true)]
    [string]$ProfileCacheDir
  )
  try {
    Add-Type -AssemblyName System.Web.Extensions -ErrorAction Stop
    $defaultDir = Join-Path $ProfileCacheDir "Default"
    if (-not (Test-Path $defaultDir)) {
      New-Item -ItemType Directory -Force -Path $defaultDir | Out-Null
    }
    $prefsPath = Join-Path $defaultDir "Preferences"
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    $serializer = New-Object System.Web.Script.Serialization.JavaScriptSerializer
    $serializer.MaxJsonLength = [int]::MaxValue
    $serializer.RecursionLimit = 256

    $prefs = $null
    if (Test-Path $prefsPath -PathType Leaf) {
      $raw = [System.IO.File]::ReadAllText($prefsPath, $utf8NoBom)
      if (-not [string]::IsNullOrWhiteSpace($raw)) {
        try {
          $parsed = $serializer.DeserializeObject($raw)
          if ($parsed -is [System.Collections.IDictionary]) {
            $prefs = $parsed
          }
        } catch {
          $prefs = $null
        }
      }
    }
    if (-not $prefs) {
      $prefs = @{}
    }

    if (-not $prefs.ContainsKey("edge_mouse_gesture") -or -not ($prefs["edge_mouse_gesture"] -is [System.Collections.IDictionary])) {
      $prefs["edge_mouse_gesture"] = @{}
    }
    $prefs["edge_mouse_gesture"]["enabled"] = $false
    $prefs["edge_mouse_gesture"]["engaged"] = $false

    if (-not $prefs.ContainsKey("edge") -or -not ($prefs["edge"] -is [System.Collections.IDictionary])) {
      $prefs["edge"] = @{}
    }
    if (-not $prefs["edge"].ContainsKey("mouse_gesture") -or -not ($prefs["edge"]["mouse_gesture"] -is [System.Collections.IDictionary])) {
      $prefs["edge"]["mouse_gesture"] = @{}
    }
    $prefs["edge"]["mouse_gesture"]["enabled"] = $false

    $jsonOut = $serializer.Serialize($prefs)
    $tmpPath = Join-Path $defaultDir "Preferences.tmp"
    [System.IO.File]::WriteAllText($tmpPath, $jsonOut, $utf8NoBom)
    Move-Item -LiteralPath $tmpPath -Destination $prefsPath -Force
  } catch {
    Write-Warning "写入 Edge Preferences 禁用鼠标手势失败: $($_.Exception.Message)"
  }
}

# Find available port starting from $Port
$listener = $null
for ($p = $Port; $p -lt $Port + 20; $p++) {
  try {
    $l = New-Object System.Net.HttpListener
    $l.Prefixes.Add("http://127.0.0.1:$p/")
    $l.Start()
    $listener = $l
    $Port = $p
    break
  } catch {
    if ($l) { try { $l.Close() } catch {} }
  }
}

if (-not $listener) {
  Write-Error "无法监听本地端口，请检查防火墙或端口占用。"
  exit 1
}

$url = "http://127.0.0.1:$Port/"
Write-Host "Counter-Strike 1.6 本地服务已启动: $url"

$appProcess = $null
$appLaunchTime = $null
if ($LaunchApp) {
  $candidates = @(
    "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    "C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    "C:\Program Files\Google\Chrome\Application\chrome.exe",
    "C:\Program Files (x86)\Google\Chrome\Application\chrome.exe"
  )
  $browser = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
  if ($browser) {
    $isEdge = ([System.IO.Path]::GetFileName($browser) -ieq "msedge.exe")
    if ($isEdge) {
      Disable-EdgeMouseGesture -ProfileCacheDir $CacheDir
    }
    $launchArgs = @(
      "--app=$url",
      "--user-data-dir=`"$CacheDir`"",
      "--start-maximized",
      "--window-size=1600,960",
      "--autoplay-policy=no-user-gesture-required",
      "--no-first-run",
      "--no-default-browser-check",
      "--overscroll-history-navigation=0"
    )
    if ($isEdge) {
      $launchArgs += "--disable-features=msEdgeMouseGestureSupported,msEdgeMouseGesture,msEdgeMouseGestureDefaultEnabled"
    }
    $appProcess = Start-Process -FilePath $browser -ArgumentList $launchArgs -PassThru
    $appLaunchTime = Get-Date
    Write-Host "已以桌面独立窗口启动 CS 1.6 (PID: $($appProcess.Id))"
  } else {
    Start-Process $url
  }
}

$mimeTypes = @{
  ".html" = "text/html; charset=utf-8"
  ".css"  = "text/css; charset=utf-8"
  ".js"   = "application/javascript; charset=utf-8"
  ".mjs"  = "application/javascript; charset=utf-8"
  ".json" = "application/json; charset=utf-8"
  ".png"  = "image/png"
  ".jpg"  = "image/jpeg"
  ".jpeg" = "image/jpeg"
  ".webp" = "image/webp"
  ".svg"  = "image/svg+xml"
  ".ico"  = "image/x-icon"
  ".wav"  = "audio/wav"
  ".ogg"  = "audio/ogg"
  ".mp3"  = "audio/mpeg"
  ".mdl"  = "application/octet-stream"
  ".wad"  = "application/octet-stream"
  ".spr"  = "application/octet-stream"
  ".glb"  = "model/gltf-binary"
  ".gltf" = "model/gltf+json"
  ".bin"  = "application/octet-stream"
  ".hdr"  = "application/octet-stream"
  ".wasm" = "application/wasm"
}

try {
  $monitorProcessExit = $true
  while ($listener.IsListening) {
    $asyncResult = $listener.BeginGetContext($null, $null)
    while (-not $asyncResult.AsyncWaitHandle.WaitOne(250)) {
      if ($LaunchApp -and $monitorProcessExit -and $appProcess -and $appProcess.HasExited) {
        # If Chromium handed off the app window to an existing browser process within 3s, keep server alive!
        if ($appLaunchTime -and ((Get-Date) - $appLaunchTime).TotalSeconds -lt 3.0) {
          $monitorProcessExit = $false
        } else {
          $listener.Stop()
          break
        }
      }
    }
    if (-not $listener.IsListening) { break }

    $context = $null
    try {
      $context = $listener.EndGetContext($asyncResult)
      $reqPath = [System.Uri]::UnescapeDataString($context.Request.Url.AbsolutePath)
      if ($reqPath -eq "/" -or [string]::IsNullOrWhiteSpace($reqPath)) {
        $reqPath = "/index.html"
      }

      $relPath = ($reqPath.TrimStart('/') -replace '/', '\')
      $fullPath = $null
      if ($reqPath.StartsWith("/cstrike/", [System.StringComparison]::OrdinalIgnoreCase) -and -not [string]::IsNullOrWhiteSpace($CstrikeDirFull)) {
        $subRel = ($reqPath.Substring(9) -replace '/', '\')
        $cand = [System.IO.Path]::GetFullPath((Join-Path $CstrikeDir $subRel))
        if ($cand.StartsWith($CstrikeDirFull, [System.StringComparison]::OrdinalIgnoreCase) -and (Test-Path $cand -PathType Leaf)) {
          $fullPath = $cand
        }
      } else {
        $cand = [System.IO.Path]::GetFullPath((Join-Path $RootDir $relPath))
        if ($cand.StartsWith($RootDirFull, [System.StringComparison]::OrdinalIgnoreCase) -and (Test-Path $cand -PathType Leaf)) {
          $fullPath = $cand
        }
      }

      if (-not $fullPath) {
        $context.Response.StatusCode = 404
        if ($context.Request.HttpMethod -ne "HEAD") {
          $bytes = [System.Text.Encoding]::UTF8.GetBytes("404 Not Found")
          $context.Response.ContentLength64 = $bytes.Length
          $context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
        }
        continue
      }

      $ext = [System.IO.Path]::GetExtension($fullPath).ToLowerInvariant()
      $context.Response.ContentType = if ($mimeTypes.ContainsKey($ext)) { $mimeTypes[$ext] } else { "application/octet-stream" }
      $context.Response.Headers.Add("Cache-Control", "no-cache")
      if ($context.Request.HttpMethod -eq "HEAD") {
        $fi = Get-Item -LiteralPath $fullPath
        $context.Response.ContentLength64 = $fi.Length
      } else {
        $bytes = [System.IO.File]::ReadAllBytes($fullPath)
        $context.Response.ContentLength64 = $bytes.Length
        $context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
      }
    } catch {
      # Ignore client-aborted transfers (e.g. browser refresh / navigation mid-stream)
    } finally {
      if ($context) { try { $context.Response.Close() } catch {} }
    }
  }
} finally {
  if ($listener) { try { $listener.Close() } catch {} }
}
