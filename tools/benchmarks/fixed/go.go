// Benchmark only. Both handlers serve the same synthetic delta on loopback.
package main

import (
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os"
	"strconv"
	"time"
)

func must(err error) {
	if err != nil {
		panic(err)
	}
}

func main() {
	var frame struct {
		Request, Headers map[string]string
		Body             []byte
	}
	data, err := os.ReadFile("frame.json")
	must(err)
	must(json.Unmarshal(data, &frame))
	headers := http.Header{}
	for k, v := range frame.Headers {
		headers.Set(k, v)
	}
	headers.Set("Content-Length", strconv.Itoa(len(frame.Body)))
	base := frame.Request["Aayo-Base"]
	server := http.Server{
		IdleTimeout: 15 * time.Second,
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Method != "GET" || r.URL.Path != "/api/live" ||
				r.Header.Get("Aayo-Base") != base ||
				r.Header.Get("Accept-Encoding") != "gzip, deflate, br, zstd" {
				w.WriteHeader(http.StatusNotFound)
				return
			}
			h := w.Header()
			for k, v := range headers {
				h[k] = v
			}
			w.Write(frame.Body)
		}),
	}
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	must(err)
	fmt.Println(listener.Addr().(*net.TCPAddr).Port)
	must(server.Serve(listener))
}
