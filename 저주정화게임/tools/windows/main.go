// Console launcher. build.py supplies the payload from a clean temporary directory.
package main

import (
	_ "embed"
	"fmt"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
)

//go:embed payload.zip
var payload []byte

// Selected at build time, never by a browser or a user-provided script path.
var edition = "solo"

func run() error {
	base, err := os.UserCacheDir() // %LOCALAPPDATA% on Windows
	if err != nil || !filepath.IsAbs(base) {
		return fmt.Errorf("Windows 사용자 데이터 폴더를 찾지 못했습니다.")
	}
	folder, script := "InyeonLocal", "local.js"
	if edition == "server" {
		folder, script = "InyeonServer", "desktop.js"
	} else if edition == "demo" {
		folder, script = "AdCurseDemo", "demo.js"
	} else if edition == "beta" {
		folder, script = "AdCurseBeta", "demo.js"
	}
	dir, err := install(filepath.Join(base, folder, "app"), payload)
	if err != nil {
		return err
	}

	// No shell or arbitrary arguments. Keep Node's startup independent of global overrides.
	os.Unsetenv("NODE_OPTIONS")
	os.Unsetenv("NODE_PATH")
	args := []string{script}
	if edition == "beta" {
		args = append(args, "--beta")
	}
	if len(os.Args) == 2 && os.Args[1] == "--no-browser" {
		args = append(args, "--no-browser")
	} else if edition == "demo" || edition == "beta" {
		args = append(args, "--open")
	}
	cmd := exec.Command(filepath.Join(dir, "runtime", "node.exe"), args...)
	cmd.Dir = dir
	cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
	// Both processes share the console. Let Node handle Ctrl+C and close SQLite.
	interrupts := make(chan os.Signal, 1)
	signal.Notify(interrupts, os.Interrupt)
	defer signal.Stop(interrupts)
	return cmd.Run()
}

func main() {
	if edition == "server" {
		fmt.Println("인연록 2.5 시제품 · 초대 서버를 준비합니다.")
	} else if edition == "demo" {
		fmt.Println("AdCurse · 로컬 통합 테스트를 준비합니다.")
	} else if edition == "beta" {
		fmt.Println("AdCurse · 비공개 초대 서버를 준비합니다.")
	} else {
		fmt.Println("인연록 2.5 시제품 · 로컬 게임을 준비합니다.")
	}
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "게임을 시작하지 못했습니다.", err)
		fmt.Println("Enter 키를 누르면 닫힙니다.")
		fmt.Scanln()
		os.Exit(1)
	}
}
