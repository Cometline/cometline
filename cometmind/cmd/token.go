package cmd

import (
	"fmt"
	"os"
	"strconv"
	"strings"

	"github.com/Cometline/cometline/cometmind/internal/clientauth"
	"github.com/spf13/cobra"
)

const (
	tokenFDFlag    = "client-token-fd"
	tokenStdinFlag = "client-token-stdin"
	// carriedTokenFD is where reexec leaves the token for the next process.
	carriedTokenFD = 3
)

var (
	serveTokenFD    int
	serveTokenStdin bool
	// serveDesktop is set when a launcher supplied the client token.
	serveDesktop bool
)

var tokenCmd = &cobra.Command{
	Use:   "token",
	Short: "Print the client token that authorizes changes through the local API",
	Long:  "Print the client token of a `cometmind serve` started without a launcher-supplied token. Send it as `Authorization: Bearer <token>`.",
	Args:  cobra.NoArgs,
	RunE: func(cmd *cobra.Command, _ []string) error {
		token, err := clientauth.Load()
		if err != nil {
			return err
		}
		_, err = fmt.Fprintln(cmd.OutOrStdout(), token.Reveal())
		return err
	},
}

var tokenRotateCmd = &cobra.Command{
	Use:   "rotate",
	Short: "Replace the client token; it takes effect when serve restarts",
	Args:  cobra.NoArgs,
	RunE: func(cmd *cobra.Command, _ []string) error {
		token, err := clientauth.Rotate()
		if err != nil {
			return err
		}
		_, err = fmt.Fprintln(cmd.OutOrStdout(), token.Reveal())
		return err
	},
}

func init() {
	serveCmd.Flags().IntVar(&serveTokenFD, tokenFDFlag, -1, "Read the client token from this inherited file descriptor")
	serveCmd.Flags().BoolVar(&serveTokenStdin, tokenStdinFlag, false, "Read the client token from the first line of stdin")
	serveCmd.MarkFlagsMutuallyExclusive(tokenFDFlag, tokenStdinFlag)
	tokenCmd.AddCommand(tokenRotateCmd)
	rootCmd.AddCommand(tokenCmd)
}

// loadClientToken reads a launcher-supplied token, which stays in memory,
// or falls back to the token file.
func loadClientToken() (token clientauth.Token, supplied bool, err error) {
	switch {
	case serveTokenStdin:
		token, err = clientauth.Read(os.Stdin)
		return token, true, err
	case serveTokenFD >= 0:
		if serveTokenFD < 3 {
			return token, true, fmt.Errorf("--%s must be 3 or higher", tokenFDFlag)
		}
		f := os.NewFile(uintptr(serveTokenFD), "client-token")
		token, err = clientauth.Read(f)
		_ = f.Close()
		return token, true, err
	}
	token, err = clientauth.LoadOrCreate()
	return token, false, err
}

// withCarriedToken points the token flags in args at carriedTokenFD.
func withCarriedToken(args []string) []string {
	out := make([]string, 0, len(args)+1)
	for i := 0; i < len(args); i++ {
		name, _, inline := strings.Cut(strings.TrimPrefix(args[i], "--"), "=")
		if strings.HasPrefix(args[i], "--") && (name == tokenFDFlag || name == tokenStdinFlag) {
			if name == tokenFDFlag && !inline {
				i++
			}
			continue
		}
		out = append(out, args[i])
	}
	return append(out, "--"+tokenFDFlag+"="+strconv.Itoa(carriedTokenFD))
}
