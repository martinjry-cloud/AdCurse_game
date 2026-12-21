package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"strings"
)

// Only the embedded read-only app belongs here. The sibling local.sqlite
// is managed by local.js and survives updates.
func install(base string, data []byte) (string, error) {
	z, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return "", err
	}
	for _, f := range z.File {
		if !fs.ValidPath(f.Name) || strings.ContainsAny(f.Name, "\\:") || !f.Mode().IsRegular() {
			return "", fmt.Errorf("invalid payload entry: %q", f.Name)
		}
	}
	dest := filepath.Join(base, fmt.Sprintf("%x", sha256.Sum256(data))[:32])
	if _, err := os.Lstat(dest); err == nil {
		return dest, verify(dest, z)
	} else if !os.IsNotExist(err) {
		return "", err
	}
	if err := os.MkdirAll(base, 0700); err != nil {
		return "", err
	}
	// Never publish a partial extraction, even if two launches race.
	tmp, err := os.MkdirTemp(base, ".extract-")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(tmp)
	for _, f := range z.File {
		destName, err := filepath.Localize(f.Name)
		if err != nil {
			return "", err
		}
		target := filepath.Join(tmp, destName)
		if err := os.MkdirAll(filepath.Dir(target), 0700); err != nil {
			return "", err
		}
		if err := unpack(target, f); err != nil {
			return "", err
		}
	}
	if err := verify(tmp, z); err != nil {
		return "", err
	}
	if err := os.Rename(tmp, dest); err != nil {
		if _, statErr := os.Lstat(dest); statErr != nil {
			return "", err
		}
		return dest, verify(dest, z)
	}
	return dest, nil
}

func unpack(name string, f *zip.File) error {
	in, err := f.Open()
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(name, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	_, copyErr := io.Copy(out, in)
	closeErr := out.Close()
	if copyErr != nil {
		return copyErr
	}
	return closeErr
}

// Hash every cached file before execution. Also reject symlinks and extra
// files (e.g. unbundled DLLs) instead of trusting a version marker.
func verify(dir string, z *zip.Reader) error {
	files := make(map[string]string)
	dirs := map[string]bool{".": true}
	for _, f := range z.File {
		files[f.Name] = f.Comment
		for d := path.Dir(f.Name); d != "."; d = path.Dir(d) {
			dirs[d] = true
		}
	}
	err := filepath.WalkDir(dir, func(name string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(dir, name)
		if err != nil {
			return err
		}
		key := filepath.ToSlash(rel)
		if d.IsDir() && dirs[key] {
			return nil
		}
		if !d.Type().IsRegular() || files[key] == "" {
			return fmt.Errorf("unexpected app file: %s", name)
		}
		file, err := os.Open(name)
		if err != nil {
			return err
		}
		defer file.Close()
		h := sha256.New()
		if _, err := io.Copy(h, file); err != nil {
			return err
		}
		if fmt.Sprintf("%x", h.Sum(nil)) != files[key] {
			return fmt.Errorf("app file changed: %s", name)
		}
		delete(files, key)
		return nil
	})
	if err != nil {
		return err
	}
	if len(files) != 0 {
		return fmt.Errorf("incomplete app folder: %s", dir)
	}
	return nil
}
