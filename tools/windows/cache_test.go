package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"fmt"
	"os"
	"path/filepath"
	"testing"
)

func fixture(t *testing.T, name, value string) []byte {
	t.Helper()
	var b bytes.Buffer
	z := zip.NewWriter(&b)
	w, err := z.CreateHeader(&zip.FileHeader{Name: name, Comment: fmt.Sprintf("%x", sha256.Sum256([]byte(value)))})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := w.Write([]byte(value)); err != nil {
		t.Fatal(err)
	}
	if err := z.Close(); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}

func TestInstallAndUpdate(t *testing.T) {
	root := filepath.Join(t.TempDir(), "인연록 테스트")
	app := filepath.Join(root, "app")
	first := fixture(t, "runtime/node.exe", "original")
	v1, err := install(app, first)
	if err != nil {
		t.Fatal(err)
	}
	if got, err := install(app, first); err != nil || got != v1 {
		t.Fatal(got, err)
	}
	db := filepath.Join(root, "local.sqlite")
	if err := os.WriteFile(db, []byte("unchanged"), 0600); err != nil {
		t.Fatal(err)
	}
	v2, err := install(app, fixture(t, "runtime/node.exe", "updated"))
	if err != nil || v1 == v2 {
		t.Fatal(v2, err)
	}
	if b, err := os.ReadFile(db); err != nil || string(b) != "unchanged" {
		t.Fatal("database changed")
	}
}

func TestDamagedCache(t *testing.T) {
	for _, kind := range []string{"missing", "changed", "extra", "symlink"} {
		t.Run(kind, func(t *testing.T) {
			app := t.TempDir()
			data := fixture(t, "runtime/node.exe", "node")
			dir, err := install(app, data)
			if err != nil {
				t.Fatal(err)
			}
			file := filepath.Join(dir, "runtime", "node.exe")
			switch kind {
			case "missing":
				err = os.Remove(file)
			case "changed":
				err = os.WriteFile(file, []byte("fake"), 0600)
			case "extra":
				err = os.WriteFile(filepath.Join(dir, "runtime", "unknown.dll"), nil, 0600)
			case "symlink":
				if err = os.Rename(file, file+".orig"); err == nil {
					if err = os.Symlink(file+".orig", file); err != nil {
						t.Skip(err)
					}
				}
			}
			if err != nil {
				t.Fatal(err)
			}
			if _, err := install(app, data); err == nil {
				t.Fatal("accepted modified cache")
			}
		})
	}
}
func TestUnsafeNames(t *testing.T) {
	for _, name := range []string{"../local.sqlite", "/escape", "runtime/../escape", "..\\escape", "node.exe:metadata"} {
		if _, err := install(t.TempDir(), fixture(t, name, "x")); err == nil {
			t.Fatalf("unexpected extraction of %s", name)
		}
	}
}
