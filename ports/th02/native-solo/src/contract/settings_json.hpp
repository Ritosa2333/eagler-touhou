#pragma once
#include <charconv>
#include <map>
#include <stdexcept>
#include <string>
#include <string_view>
#include <utility>

namespace soew {
struct SettingsJson {
    struct Value {std::string text;bool integer=false,boolean=false,string=false;};
    // Validate all JSON values, including wrong-type and unknown fields, before applying any option.
    struct Reader {
        std::string_view s;
        std::size_t i=0;
        [[noreturn]] static void bad(){throw std::runtime_error("Malformed settings JSON; file protected");}
        void ws(){while(i<s.size()&&(s[i]==' '||s[i]=='\n'||s[i]=='\r'||s[i]=='\t'))++i;}
        bool accept(char c){ws();if(i<s.size()&&s[i]==c){++i;return true;}return false;}
        void take(char c){if(!accept(c))bad();}
        unsigned hex(){unsigned value=0;for(int n=0;n<4;++n){if(i==s.size())bad();const char c=s[i++];value*=16;if(c>='0'&&c<='9')value+=c-'0';else if(c>='a'&&c<='f')value+=c-'a'+10;else if(c>='A'&&c<='F')value+=c-'A'+10;else bad();}return value;}
        std::string str(){
            take('"');std::string out;
            while(i<s.size()){
                const unsigned char c=s[i++];if(c=='"')return out;if(c<32)bad();
                if(c!='\\'){out+=char(c);continue;}
                if(i==s.size())bad();
                const char escape=s[i++];
                switch(escape){
                case '"':case '\\':case '/':out+=escape;break;
                case 'b':out+='\b';break;case 'f':out+='\f';break;case 'n':out+='\n';break;case 'r':out+='\r';break;case 't':out+='\t';break;
                case 'u':{
                    unsigned cp=hex();if(cp>=0xd800&&cp<=0xdbff){if(i+2>s.size()||s[i++]!='\\'||s[i++]!='u')bad();const unsigned low=hex();if(low<0xdc00||low>0xdfff)bad();cp=0x10000+((cp-0xd800)<<10)+(low-0xdc00);}else if(cp>=0xdc00&&cp<=0xdfff)bad();
                    if(cp<0x80)out+=char(cp);else if(cp<0x800){out+=char(0xc0|(cp>>6));out+=char(0x80|(cp&63));}else if(cp<0x10000){out+=char(0xe0|(cp>>12));out+=char(0x80|((cp>>6)&63));out+=char(0x80|(cp&63));}else{out+=char(0xf0|(cp>>18));out+=char(0x80|((cp>>12)&63));out+=char(0x80|((cp>>6)&63));out+=char(0x80|(cp&63));}break;
                }
                default:bad();
                }
            }bad();
        }
        Value value(unsigned depth=0){
            if(depth>32)bad();
            ws();if(i==s.size())bad();
            if(s[i]=='"')return {str(),false,false,true};
            if(accept('{')){if(!accept('}')){do{str();take(':');value(depth+1);}while(accept(','));take('}');}return {};}
            if(accept('[')){if(!accept(']')){do{value(depth+1);}while(accept(','));take(']');}return {};}
            const auto start=i;
            for(const auto literal:{std::string_view("true"),std::string_view("false"),std::string_view("null")})if(s.substr(i,literal.size())==literal){i+=literal.size();return {std::string(literal),false,literal!="null"};}
            if(s[i]=='-')++i;
            if(i==s.size())bad();
            if(s[i]=='0')++i;else{if(s[i]<'1'||s[i]>'9')bad();while(i<s.size()&&s[i]>='0'&&s[i]<='9')++i;}
            bool whole=true;
            if(i<s.size()&&s[i]=='.'){whole=false;++i;const auto digits=i;while(i<s.size()&&s[i]>='0'&&s[i]<='9')++i;if(i==digits)bad();}
            if(i<s.size()&&(s[i]=='e'||s[i]=='E')){whole=false;++i;if(i<s.size()&&(s[i]=='+'||s[i]=='-'))++i;const auto digits=i;while(i<s.size()&&s[i]>='0'&&s[i]<='9')++i;if(i==digits)bad();}
            Value out{std::string(s.substr(start,i-start)),false,false};int n=0;const auto r=std::from_chars(out.text.data(),out.text.data()+out.text.size(),n);out.integer=whole&&r.ec==std::errc{}&&r.ptr==out.text.data()+out.text.size();return out;
        }
    };
    static std::map<std::string,Value> parse(std::string_view s){
        Reader r{s};std::map<std::string,Value> result;r.take('{');
        if(!r.accept('}')){do{auto key=r.str();r.take(':');auto value=r.value();if(!result.emplace(std::move(key),std::move(value)).second)Reader::bad();}while(r.accept(','));r.take('}');}
        r.ws();if(r.i!=s.size())Reader::bad();return result;
    }
};
}
