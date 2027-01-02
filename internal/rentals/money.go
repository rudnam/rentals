package rentals

import (
	"regexp"
	"strings"
	"time"

	"github.com/rudnam/rentals/internal/db"
)

// Income and expenses typed in by hand.

const (
	moneyIncome  = "income"
	moneyExpense = "expense"
)

var yearMonth = regexp.MustCompile(`^\d{4}-(0[1-9]|1[0-2])$`)

type MoneyInput struct {
	Kind      string  `json:"kind"`
	Name      string  `json:"name"`
	Amount    float64 `json:"amount"`
	On        string  `json:"on"`
	Monthly   bool    `json:"monthly"`
	LastMonth string  `json:"last_month"`
	Note      string  `json:"note"`
	// From is, when changing a monthly one, the first month (YYYY-MM) the
	// change is for: the months before it stay as they were.
	From string `json:"from"`
}

func (in *MoneyInput) check() error {
	if in.Kind != moneyIncome && in.Kind != moneyExpense {
		return bad("Choose income or expense.")
	}
	var err error
	if in.Name, err = clean("name", in.Name, 60); err != nil {
		return err
	}
	if err := notNegative(in.Amount); err != nil {
		return err
	}
	if in.Amount = round2(in.Amount); in.Amount == 0 {
		return bad("Enter the amount.")
	}
	if err := isDate("date", in.On); err != nil {
		return err
	}
	if !in.Monthly {
		in.LastMonth = ""
	}
	if in.LastMonth != "" && (!yearMonth.MatchString(in.LastMonth) || in.LastMonth < in.On[:7]) {
		return bad("Choose the last month.")
	}
	if in.From != "" && !yearMonth.MatchString(in.From) {
		return bad("Choose the month.")
	}
	in.Note = strings.TrimSpace(in.Note)
	return atMost("note", in.Note, 500)
}

func (c *change) moneyItem(id int64) (MoneyItem, error) {
	for _, m := range c.book.Money {
		if m.ID == id {
			return m, nil
		}
	}
	return MoneyItem{}, missing("record")
}

func (c *change) createMoney(in MoneyInput) error {
	return c.CreateMoneyItem(c.ctx, CreateMoneyItemParams{
		UserID: c.user, Kind: in.Kind, Name: in.Name, Amount: in.Amount, HappenedOn: in.On,
		Monthly: flag(in.Monthly), LastMonth: in.LastMonth, Note: in.Note, CreatedAt: db.Now().Format(time.RFC3339),
	})
}

func (c *change) updateMoney(id int64, in MoneyInput) error {
	return c.UpdateMoneyItem(c.ctx, UpdateMoneyItemParams{
		ID: id, UserID: c.user, Kind: in.Kind, Name: in.Name, Amount: in.Amount, HappenedOn: in.On,
		Monthly: flag(in.Monthly), LastMonth: in.LastMonth, Note: in.Note,
	})
}

func addMoney(c *change, _ int64, in MoneyInput) error {
	if err := in.check(); err != nil {
		return err
	}
	return c.createMoney(in)
}

func editMoney(c *change, id int64, in MoneyInput) error {
	old, err := c.moneyItem(id)
	if err != nil {
		return err
	}
	if err := in.check(); err != nil {
		return err
	}
	if !old.Monthly || in.From == "" || in.From <= old.On[:7] {
		return c.updateMoney(id, in)
	}
	// The old one ends the month before, and the changed one goes on from there.
	first, _ := time.Parse("2006-01", in.From)
	if err := c.updateMoney(id, MoneyInput{
		Kind: old.Kind, Name: old.Name, Amount: old.Amount, On: old.On, Monthly: true,
		LastMonth: first.AddDate(0, 0, -1).Format("2006-01"), Note: old.Note,
	}); err != nil {
		return err
	}
	if in.On[:7] != in.From {
		in.On = dayIn(first, in.On)
	}
	if in.LastMonth != "" && in.LastMonth < in.From {
		return bad("Choose the last month.")
	}
	return c.createMoney(in)
}

// dayIn is the date's day in another month, or its last day when it's shorter.
func dayIn(month time.Time, date string) string {
	d, _ := time.Parse(time.DateOnly, date)
	last := month.AddDate(0, 1, -1).Day()
	return month.AddDate(0, 0, min(d.Day(), last)-1).Format(time.DateOnly)
}

func removeMoney(c *change, id int64, _ none) error {
	if _, err := c.moneyItem(id); err != nil {
		return err
	}
	return c.DeleteMoneyItem(c.ctx, DeleteMoneyItemParams{ID: id, UserID: c.user})
}
