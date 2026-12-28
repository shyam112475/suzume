from __future__ import annotations

import os
import platform
import shutil
import subprocess
import sys
import webbrowser
from datetime import datetime
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import psutil

from backend.config import config

ALLOWED_APPS: dict[str, list[str]] = {
    "visual studio": ["devenv.exe"],
    "vs code": ["code"],
    "vscode": ["code"],
    "chrome": ["chrome.exe", "google-chrome"],
    "edge": ["msedge.exe"],
    "notepad": ["notepad.exe"],
    "terminal": ["wt.exe", "powershell.exe"],
    "powershell": ["powershell.exe"],
    "explorer": ["explorer.exe"],
    "file explorer": ["explorer.exe"],
    "calculator": ["calc.exe"],
}


class WindowsAutomationService:
    def system_info(self) -> dict[str, Any]:
        vm = psutil.virtual_memory()
        processes: list[dict[str, Any]] = []
        for proc in sorted(
            psutil.process_iter(["pid", "name", "memory_info"]),
            key=lambda p: (p.info.get("memory_info").rss if p.info.get("memory_info") else 0),
            reverse=True,
        )[:15]:
            mem = proc.info.get("memory_info")
            processes.append(
                {
                    "pid": proc.info.get("pid"),
                    "name": proc.info.get("name"),
                    "memory_mb": round((mem.rss / (1024 * 1024)), 1) if mem else 0.0,
                }
            )
        return {
            "os_name": platform.system(),
            "os_version": platform.version(),
            "hostname": platform.node(),
            "cpu_count": os.cpu_count() or 1,
            "total_memory_gb": round(vm.total / (1024**3), 2),
            "free_memory_gb": round(vm.available / (1024**3), 2),
            "running_apps": processes,
        }

    def open_application(self, app_name: str, target_path: str | None = None) -> str:
        key = app_name.strip().lower()
        candidates = ALLOWED_APPS.get(key, [app_name.strip()])

        executable = None
        for cand in candidates:
            found = shutil.which(cand)
            if found:
                executable = found
                break

        if not executable and sys.platform == "win32":
            if key not in ALLOWED_APPS:
                return f"Application '{app_name}' is not in ALLOWED_APPS. Refusing arbitrary shell launch."
            safe_exe = candidates[0]
            try:
                if target_path:
                    subprocess.Popen([safe_exe, target_path], close_fds=True)
                else:
                    subprocess.Popen([safe_exe], close_fds=True)
                return f"Launched {app_name} ({safe_exe}) on Windows."
            except OSError as exc:
                return f"Could not launch {safe_exe}: {exc}"

        if not executable:
            return f"Application '{app_name}' was not found on PATH."

        launch_cmd = [executable]
        if target_path:
            launch_cmd.append(target_path)
        subprocess.Popen(launch_cmd)
        return f"Opened {app_name} ({executable})."

    def close_application(self, app_name: str) -> str:
        target = app_name.strip().lower()
        closed = 0
        for proc in psutil.process_iter(["name"]):
            name = (proc.info.get("name") or "").lower()
            if target in name:
                proc.terminate()
                closed += 1
        return f"Sent graceful terminate signal to {closed} process(es) matching '{app_name}'."

    def open_website(self, url: str) -> str:
        parsed = urlparse(url)
        if parsed.scheme not in {"http", "https"}:
            raise ValueError("Only http and https URLs are permitted.")
        webbrowser.open(url)
        return f"Opened {url} in default browser."

    def create_folder(self, folder_name: str, location: str = "desktop") -> str:
        base = Path.home() / "Desktop" if location.lower() == "desktop" else config.projects_root
        target = (base / folder_name).resolve()
        if not str(target).startswith(str(base.resolve())):
            raise ValueError("Path traversal outside allowed root is blocked.")
        target.mkdir(parents=True, exist_ok=True)
        return f"Created folder at {target}"

    def write_file(self, relative_path: str, content: str, location: str = "desktop") -> str:
        base = Path.home() / "Desktop" if location.lower() == "desktop" else config.projects_root
        target = (base / relative_path).resolve()
        if not str(target).startswith(str(base.resolve())):
            raise ValueError("Path traversal outside allowed root is blocked.")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding="utf-8")
        return f"Saved file at {target} ({len(content)} chars)."

    def delete_file_or_folder(self, relative_path: str, location: str = "desktop") -> str:
        base = Path.home() / "Desktop" if location.lower() == "desktop" else config.projects_root
        target = (base / relative_path).resolve()
        if target == base.resolve() or not str(target).startswith(str(base.resolve())):
            raise ValueError("Cannot delete base directory or traverse outside allowed root.")
        if not target.exists():
            return f"Path not found: {target}"
        if target.is_dir():
            shutil.rmtree(target)
        else:
            target.unlink()
        return f"Deleted {target}."

    def take_screenshot(self, save_name: str | None = None) -> str:
        import mss
        from PIL import Image

        filename = save_name or f"suzume_{datetime.now().strftime('%Y%m%d_%H%M%S')}.png"
        safe_name = "".join(c if c.isalnum() or c in "._-" else "_" for c in filename)
        output_path = config.screenshots_dir / safe_name

        with mss.mss() as sct:
            monitor = sct.monitors[1] if len(sct.monitors) > 1 else sct.monitors[0]
            raw = sct.grab(monitor)
            img = Image.frombytes("RGB", raw.size, raw.bgra, "raw", "BGRX")
            img.save(output_path)
        return f"Saved screenshot to {output_path}"

    def keyboard_mouse_action(self, action_type: str, value: str) -> str:
        import pyautogui

        pyautogui.FAILSAFE = True
        if action_type == "hotkey":
            keys = [k.strip() for k in value.split("+") if k.strip()]
            pyautogui.hotkey(*keys)
            return f"Sent hotkey: {'+'.join(keys)}"
        if action_type == "type_text":
            pyautogui.write(value, interval=0.02)
            return f"Typed {len(value)} characters."
        if action_type == "press_key":
            pyautogui.press(value)
            return f"Pressed key: {value}"
        raise ValueError(f"Unsupported input action: {action_type}")

    def run_powershell(self, command: str) -> str:
        shell = "powershell" if sys.platform == "win32" else "pwsh"
        if not shutil.which(shell):
            return f"PowerShell ({shell}) is not available on this host."
        result = subprocess.run(
            [shell, "-NoProfile", "-Command", command],
            capture_output=True,
            text=True,
            timeout=20,
            check=False,
        )
        stdout = result.stdout.strip()
        stderr = result.stderr.strip()
        if result.returncode != 0:
            return f"Exit {result.returncode}: {stderr or stdout}"
        return stdout or "Command completed with no output."
