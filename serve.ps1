# 원미지역아동센터 홈페이지 - 내 컴퓨터에서 미리보기용 간단한 웹 서버
# 실행: powershell -ExecutionPolicy Bypass -File serve.ps1   →  http://localhost:5500/index.html
$port = 5500
$root = $PSScriptRoot
$types = @{ '.html'='text/html; charset=utf-8'; '.png'='image/png'; '.svg'='image/svg+xml'; '.jpg'='image/jpeg'; '.css'='text/css'; '.js'='application/javascript' }
$l = New-Object System.Net.HttpListener
$l.Prefixes.Add("http://localhost:$port/")
$l.Start()
Write-Host "열기: http://localhost:$port/index.html  (끄려면 Ctrl+C)"
while ($l.IsListening) {
  $c = $l.GetContext()
  $rel = [Uri]::UnescapeDataString($c.Request.Url.AbsolutePath.TrimStart('/'))
  if ($rel -eq '') { $rel = 'index.html' }
  $path = [IO.Path]::GetFullPath((Join-Path $root $rel))
  if ($path.StartsWith($root) -and (Test-Path $path -PathType Leaf)) {
    $bytes = [IO.File]::ReadAllBytes($path)
    $ext = [IO.Path]::GetExtension($path).ToLower()
    $c.Response.ContentType = $(if ($types[$ext]) { $types[$ext] } else { 'application/octet-stream' })
    $c.Response.OutputStream.Write($bytes, 0, $bytes.Length)
  } else { $c.Response.StatusCode = 404 }
  $c.Response.Close()
}
