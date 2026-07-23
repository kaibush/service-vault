package vaultcrypto

import (
	"bytes"
	"testing"
)

func TestCipherAuthenticatesAAD(t *testing.T) {
	cipher, err := NewCipher(bytes.Repeat([]byte{0x33}, 32))
	if err != nil { t.Fatal(err) }
	encrypted, err := cipher.Encrypt([]byte("secret"), "service:1:password")
	if err != nil { t.Fatal(err) }
	plaintext, err := cipher.Decrypt(encrypted, "service:1:password")
	if err != nil || string(plaintext) != "secret" { t.Fatalf("decrypt failed: %v", err) }
	if _, err := cipher.Decrypt(encrypted, "service:2:password"); err == nil {
		t.Fatal("decrypt should fail with different AAD")
	}
}
