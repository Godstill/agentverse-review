$ErrorActionPreference = 'Stop'
$configPath = Join-Path $env:LOCALAPPDATA 'AgentVerseReview\relay-config.json'
$exitCode = 1

try {
    if (Test-Path -LiteralPath $configPath) {
        $config = Get-Content -LiteralPath $configPath -Raw | ConvertFrom-Json
        $endpoint = [Uri]$config.endpoint
        if (-not $endpoint.IsAbsoluteUri -or $endpoint.Scheme -notin @('http', 'https') -or
            $endpoint.UserInfo -or $endpoint.Query -or $endpoint.Fragment) {
            throw 'Saved relay endpoint must be an HTTP(S) URL without credentials or query parameters.'
        }
        if ($config.protocol -notin @('responses', 'chat-completions') -or
            [string]::IsNullOrWhiteSpace($config.model)) {
            throw 'Saved relay protocol or model is invalid.'
        }
        $endpointPath = if ($config.protocol -eq 'responses') { '/responses' } else { '/chat/completions' }
        $baseUrl = $endpoint.AbsoluteUri.TrimEnd('/')
        if (-not $baseUrl.EndsWith($endpointPath)) {
            throw 'Saved relay endpoint does not match its protocol.'
        }
        $baseUrl = $baseUrl.Substring(0, $baseUrl.Length - $endpointPath.Length)
        $secureKey = Import-Clixml -LiteralPath $config.credential
        if ($secureKey -isnot [Security.SecureString]) {
            throw 'Saved relay credential must be a DPAPI protected SecureString.'
        }
        $keyPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)
        try {
            $env:AGENT_RELAY_API_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($keyPointer)
        } finally {
            [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($keyPointer)
            $secureKey.Dispose()
        }
        $env:VITE_LOCAL_AGENT_RELAY_BASE_URL = $baseUrl
        $env:VITE_LOCAL_AGENT_RELAY_MODEL = $config.model.Trim()
        $env:VITE_LOCAL_AGENT_RELAY_PROTOCOL = $config.protocol
        Write-Host 'Using the saved relay connection through the local server.'
    }
    & node.exe (Join-Path $PSScriptRoot '..\node_modules\vite\bin\vite.js') --host 127.0.0.1 --port 3000 @args
    $exitCode = $LASTEXITCODE
} catch {
    Write-Error 'Unable to start the review app. Check the local relay configuration and saved Windows credential.' -ErrorAction Continue
} finally {
    Remove-Item Env:AGENT_RELAY_API_KEY -ErrorAction SilentlyContinue
    Remove-Item Env:VITE_LOCAL_AGENT_RELAY_BASE_URL -ErrorAction SilentlyContinue
    Remove-Item Env:VITE_LOCAL_AGENT_RELAY_MODEL -ErrorAction SilentlyContinue
    Remove-Item Env:VITE_LOCAL_AGENT_RELAY_PROTOCOL -ErrorAction SilentlyContinue
}
exit $exitCode
