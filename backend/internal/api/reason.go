package api

import (
	"errors"
	"fmt"
	"slices"
	"strings"
	"syscall"

	validation "github.com/go-ozzo/ozzo-validation/v4"
)

// Why something was refused, in the words of the screens that show it.

var fieldNames = map[string]string{
	"date":             "data",
	"pay_day":          "data",
	"convert_day":      "data",
	"payment_date":     "data",
	"month":            "mês",
	"description":      "descrição",
	"amount":           "valor",
	"merchant":         "estabelecimento",
	"holder":           "portador",
	"category":         "categoria",
	"platform":         "plataforma",
	"default_platform": "plataforma",
	"client":           "cliente",
	"invoice":          "fatura",
	"fii":              "fundo",
	"name":             "nome",
}

// saveReason tells why a record was not saved.
func saveReason(err error) string {
	var fields validation.Errors
	if !errors.As(err, &fields) {
		return "não foi possível gravar: " + err.Error()
	}
	reasons := make([]string, 0, len(fields))
	for field, ferr := range fields {
		what := "valor inválido"
		var coded validation.Error
		if errors.As(ferr, &coded) {
			switch coded.Code() {
			case "validation_required":
				what = "vazio"
			case "validation_max_text_constraint":
				what = "texto longo demais"
			case "validation_not_unique", "validation_invalid_or_existing_id":
				what = "repetido"
			case "validation_missing_rel_records":
				what = "aponta para um registro que não existe"
			}
		}
		name := fieldNames[field]
		if name == "" {
			name = field
		}
		reasons = append(reasons, name+": "+what)
	}
	slices.Sort(reasons)
	return strings.Join(reasons, "; ")
}

// diskReason tells why a file was not written.
func diskReason(err error) string {
	switch {
	case errors.Is(err, syscall.ENOSPC), errors.Is(err, syscall.EDQUOT):
		return "sem espaço no disco"
	case errors.Is(err, syscall.EACCES), errors.Is(err, syscall.EPERM), errors.Is(err, syscall.EROFS):
		return "sem permissão para gravar na pasta"
	}
	return fmt.Sprintf("erro ao gravar (%v)", err)
}
