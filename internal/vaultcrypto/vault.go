package vaultcrypto

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"

	"golang.org/x/crypto/bcrypt"
)

var safeStoredName = regexp.MustCompile(`^[a-f0-9]{32}$`)

type Cipher struct {
	aead cipher.AEAD
}

func NewCipher(key []byte) (*Cipher, error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, fmt.Errorf("create AES cipher: %w", err)
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return nil, fmt.Errorf("create AES-GCM: %w", err)
	}
	return &Cipher{aead: aead}, nil
}

func (c *Cipher) Encrypt(plaintext []byte, aad string) ([]byte, error) {
	nonce := make([]byte, c.aead.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return nil, fmt.Errorf("create encryption nonce: %w", err)
	}
	return c.aead.Seal(nonce, nonce, plaintext, []byte(aad)), nil
}

func (c *Cipher) Decrypt(ciphertext []byte, aad string) ([]byte, error) {
	if len(ciphertext) < c.aead.NonceSize()+c.aead.Overhead() {
		return nil, errors.New("encrypted value is truncated")
	}
	nonce := ciphertext[:c.aead.NonceSize()]
	plaintext, err := c.aead.Open(nil, nonce, ciphertext[c.aead.NonceSize():], []byte(aad))
	if err != nil {
		return nil, errors.New("encrypted value failed authentication")
	}
	return plaintext, nil
}

func RandomHex(bytesCount int) (string, error) {
	value := make([]byte, bytesCount)
	if _, err := io.ReadFull(rand.Reader, value); err != nil {
		return "", err
	}
	const alphabet = "0123456789abcdef"
	encoded := make([]byte, len(value)*2)
	for index, item := range value {
		encoded[index*2] = alphabet[item>>4]
		encoded[index*2+1] = alphabet[item&0x0f]
	}
	return string(encoded), nil
}

func RandomToken(bytesCount int) (string, error) {
	value := make([]byte, bytesCount)
	if _, err := io.ReadFull(rand.Reader, value); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(value), nil
}

func TokenKey(token string) [32]byte {
	return sha256.Sum256([]byte(token))
}

func HashPassword(password string) ([]byte, error) {
	if err := ValidatePassword(password); err != nil {
		return nil, err
	}
	return bcrypt.GenerateFromPassword([]byte(password), 12)
}

func CheckPassword(hash []byte, password string) bool {
	return bcrypt.CompareHashAndPassword(hash, []byte(password)) == nil
}

func ValidatePassword(password string) error {
	if len([]rune(password)) < 12 {
		return errors.New("密码至少需要 12 个字符")
	}
	if len([]byte(password)) > 72 {
		return errors.New("密码最多为 72 个 UTF-8 字节")
	}
	return nil
}

func ConstantTimeEqual(left, right string) bool {
	if len(left) != len(right) {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(left), []byte(right)) == 1
}

type FileStore struct {
	root   string
	cipher *Cipher
}

func NewFileStore(root string, cipher *Cipher) (*FileStore, error) {
	if err := os.MkdirAll(root, 0o700); err != nil {
		return nil, fmt.Errorf("create screenshot directory: %w", err)
	}
	if err := os.Chmod(root, 0o700); err != nil {
		return nil, fmt.Errorf("protect screenshot directory: %w", err)
	}
	return &FileStore{root: root, cipher: cipher}, nil
}

func (s *FileStore) NewName() (string, error) {
	return RandomHex(16)
}

func (s *FileStore) path(name string) (string, error) {
	if !safeStoredName.MatchString(name) {
		return "", errors.New("invalid encrypted screenshot name")
	}
	return filepath.Join(s.root, name+".bin"), nil
}

func (s *FileStore) Write(name string, content []byte) error {
	target, err := s.path(name)
	if err != nil {
		return err
	}
	encrypted, err := s.cipher.Encrypt(content, "screenshot:"+name)
	if err != nil {
		return err
	}
	temporary, err := os.CreateTemp(s.root, ".upload-*")
	if err != nil {
		return fmt.Errorf("create temporary screenshot: %w", err)
	}
	temporaryName := temporary.Name()
	defer os.Remove(temporaryName)
	if err := temporary.Chmod(0o600); err != nil {
		temporary.Close()
		return err
	}
	if _, err := temporary.Write(encrypted); err != nil {
		temporary.Close()
		return fmt.Errorf("write encrypted screenshot: %w", err)
	}
	if err := temporary.Sync(); err != nil {
		temporary.Close()
		return fmt.Errorf("sync encrypted screenshot: %w", err)
	}
	if err := temporary.Close(); err != nil {
		return err
	}
	if err := os.Rename(temporaryName, target); err != nil {
		return fmt.Errorf("commit encrypted screenshot: %w", err)
	}
	return nil
}

func (s *FileStore) Read(name string) ([]byte, error) {
	path, err := s.path(name)
	if err != nil {
		return nil, err
	}
	encrypted, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	return s.cipher.Decrypt(encrypted, "screenshot:"+name)
}

func (s *FileStore) Delete(name string) error {
	path, err := s.path(name)
	if err != nil {
		return err
	}
	err = os.Remove(path)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return err
}
